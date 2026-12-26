/**
 * Post-lowering pass that rewrites canonical native:json usage to intrinsics.
 *
 * JSON.parse<T>(text) on closed supported shapes is lowered either to:
 *   __ntsc_json_parse_typed_native(text, schemaBlob)   // object path with runtime cache
 *   __ntsc_json_parse_schema_value_X(text, len, cursor) // primitive/array helpers
 *
 * JSON.stringify(value) keeps the current fast path.
 * Extended calls (`replacer` / `space`) and dynamic parse with `reviver` are
 * lowered to runtime helpers so the canonical hot paths stay unchanged.
 */
import ts from "typescript";
import { sourceExpressionOf } from "../../optimizer/member-source.ts";
import type {
  IRNode,
  IRObjectLiteral,
  IRTypedObjectLayoutMeta,
  SourceLoc,
  TopLevelStmt,
} from "../../ir/nodes.ts";
import {
  createTypedObjectLayoutRegistry,
  resolveTypedObjectLayout,
  type TypedObjectLayout,
  type TypedObjectLayoutRegistry,
} from "../../runtime/layout-planner.ts";
import {
  NATIVE_TS_ARRAY_INTRINSICS,
  NATIVE_TS_JSON_INTRINSICS,
  NATIVE_TS_STRING_INTRINSICS,
} from "../ts/catalog.ts";

const JSON_TYPED_RUNTIME = {
  failApi: "__ntsc_json_typed_fail_api",
  skipWsCursorApi: "__ntsc_json_skip_ws_cursor_api",
  peekCursorApi: "__ntsc_json_peek_cursor_api",
  advanceCursorApi: "__ntsc_json_advance_cursor_api",
  stringEqApi: "__ntsc_json_string_eq_api",
  parseStringCursorApi: "__ntsc_json_parse_string_cursor_api",
  parseNumberCursorApi: "__ntsc_json_parse_number_cursor_api",
  parseTrueCursorApi: "__ntsc_json_parse_true_cursor_api",
  parseFalseCursorApi: "__ntsc_json_parse_false_cursor_api",
  parseNullCursorApi: "__ntsc_json_parse_null_cursor_api",
} as const;

// The characters a value of each kind starts with; `union` is flat, so it has none.
const JSON_FIRST_CODES = { string: [34], boolean: [116, 102], null: [110], array: [91], object: [123], record: [123], union: [] } as const;

type JsonMethod = "stringify" | "parse";

type JsonTypedSchema =
  | { kind: "string"; key: string }
  | { kind: "number"; key: string }
  | { kind: "boolean"; key: string }
  | { kind: "null"; key: string }
  | { kind: "array"; key: string; element: JsonTypedSchema }
  // `Record<string, X>`: the keys come from the JSON, each value is an X.
  | { kind: "record"; key: string; element: JsonTypedSchema }
  // A type inside itself: the schema that is being built around it.
  | { kind: "ref"; key: string; target: JsonTypedOuter }
  // Values that the first character of the JSON tells apart: scalars of more than one kind, or an object or array that may be null.
  | { kind: "union"; key: string; members: JsonTypedSchema[] }
  | {
      kind: "object";
      key: string;
      layout: TypedObjectLayout;
      fields: Array<{
        name: string;
        optional: boolean;
        schema: JsonTypedSchema;
      }>;
    };

/** A type whose schema is under construction; `schema` is there when all it holds is known. */
interface JsonTypedOuter {
  schema: Exclude<JsonTypedSchema, { kind: "ref" }> | null;
}

interface JsonTypedHelperState {
  nextId: number;
  schemaIdByKey: Map<string, string>;
  parserNameByKey: Map<string, string>;
  entryNameByKey: Map<string, string>;
  cloneNameByKey: Map<string, string>;
  helpers: TopLevelStmt[];
}

function collectImportedJsonNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (
        !ts.isStringLiteral(node.moduleSpecifier) ||
        node.moduleSpecifier.text !== "native:json"
      ) {
        return;
      }
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "JSON") names.add(entry.name.text);
      }
    });
  }
  return names;
}

/** `JSON.stringify(...)` or `JSON.parse(...)` of the `JSON` that `native:json` gives. */
function jsonCallOf(node: Extract<IRNode, { kind: "Call" }>, importedJsonNames: ReadonlySet<string>): { method: JsonMethod; call: ts.CallExpression } | undefined {
  // By the name in the IR: a local called `JSON` in the source has another one (`distinct-locals-pass.ts`).
  if (node.callee.kind !== "MemberAccess" || node.callee.object.kind !== "Identifier" || !importedJsonNames.has(node.callee.object.name)) return undefined;
  const call = sourceExpressionOf(node);
  if (call === null || !ts.isCallExpression(call)) return undefined;
  if (!ts.isPropertyAccessExpression(call.expression) || !ts.isIdentifier(call.expression.expression)) return undefined;
  const method = call.expression.name.text;
  return method === "stringify" || method === "parse" ? { method, call } : undefined;
}

function id(name: string, loc?: SourceLoc): Extract<IRNode, { kind: "Identifier" }> {
  return { kind: "Identifier", name, loc };
}

function num(value: number, loc?: SourceLoc): Extract<IRNode, { kind: "Literal" }> {
  return { kind: "Literal", value, loc };
}

function str(value: string, loc?: SourceLoc): Extract<IRNode, { kind: "StringLiteral" }> {
  return { kind: "StringLiteral", value, loc };
}

function undef(loc?: SourceLoc): Extract<IRNode, { kind: "UndefinedLiteral" }> {
  return { kind: "UndefinedLiteral", loc };
}

function call(name: string, args: IRNode[], loc?: SourceLoc): Extract<IRNode, { kind: "Call" }> {
  return {
    kind: "Call",
    callee: id(name, loc),
    args,
    loc,
  };
}

function expr(ir: IRNode): TopLevelStmt {
  return { kind: "expr", ir };
}

function decl(name: string, initializer: IRNode): TopLevelStmt {
  return { kind: "decl", name, initializer };
}

function member(object: IRNode, property: string, loc?: SourceLoc): Extract<IRNode, { kind: "MemberAccess" }> {
  return {
    kind: "MemberAccess",
    object,
    property,
    computed: false,
    loc,
  };
}

function assign(name: string, value: IRNode, loc?: SourceLoc): TopLevelStmt {
  return {
    kind: "expr",
    ir: {
      kind: "Assignment",
      op: "assign",
      target: id(name, loc),
      value,
      loc,
    },
  };
}

function binary(
  op: Extract<IRNode, { kind: "Binary" }>["op"],
  left: IRNode,
  right: IRNode,
  loc?: SourceLoc,
): Extract<IRNode, { kind: "Binary" }> {
  return { kind: "Binary", op, left, right, loc };
}

function unionParts(type: ts.Type): ts.Type[] {
  return type.isUnion() ? type.types.filter((part) => (part.flags & ts.TypeFlags.Undefined) === 0) : [type];
}

function isStringLikeType(type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.StringLike) !== 0) return true;
  return type.isUnion() && type.types.every((part) => (part.flags & ts.TypeFlags.StringLike) !== 0);
}

function isNumberLikeType(type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) return true;
  return type.isUnion() && type.types.every((part) => (part.flags & ts.TypeFlags.NumberLike) !== 0);
}

function isBooleanLikeType(type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.BooleanLike) !== 0) return true;
  return type.isUnion() && type.types.every((part) => (part.flags & ts.TypeFlags.BooleanLike) !== 0);
}

function isNullOnlyType(type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.Null) !== 0) return true;
  return type.isUnion() && type.types.every((part) => (part.flags & ts.TypeFlags.Null) !== 0);
}

function getArrayElementType(checker: ts.TypeChecker, type: ts.Type): ts.Type | null {
  const ref = type as ts.TypeReference;
  const args = checker.getTypeArguments?.(ref) ?? ref.typeArguments ?? [];
  if (checker.isArrayType(type)) {
    return args[0] ?? null;
  }
  if (checker.isTupleType(type)) {
    if (args.length === 0) return null;
    const first = args[0] ?? null;
    if (!first) return null;
    const firstText = checker.typeToString(first);
    for (const arg of args) {
      if (checker.typeToString(arg) !== firstText) return null;
    }
    return first;
  }
  return null;
}

function buildTypedJsonUnion(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  parts: readonly ts.Type[],
  around: Map<ts.Type, JsonTypedOuter>,
): JsonTypedSchema | null {
  const members: JsonTypedSchema[] = [];
  if (parts.some(isStringLikeType)) members.push({ kind: "string", key: "string" });
  if (parts.some(isNumberLikeType)) members.push({ kind: "number", key: "number" });
  if (parts.some(isBooleanLikeType)) members.push({ kind: "boolean", key: "boolean" });
  const composed = parts.filter((part) => !isStringLikeType(part) && !isNumberLikeType(part) && !isBooleanLikeType(part) && !isNullOnlyType(part));
  // The copy of a parsed template only knows an object from null.
  if (composed.length > 1 || (composed.length === 1 && members.length > 0)) return null;
  for (const part of composed) {
    const schema = buildTypedJsonSchema(checker, layoutRegistry, part, around);
    if (!schema) return null;
    members.push(schema);
  }
  if (parts.some(isNullOnlyType)) members.push({ kind: "null", key: "null" });
  return { kind: "union", key: `union<${members.map((member) => member.key).join("|")}>`, members };
}

/** Whether code that has a `T` reads fields by their fixed place: what is parsed without the schema does not have them there. */
function hasTypedLayout(checker: ts.TypeChecker, layoutRegistry: TypedObjectLayoutRegistry, type: ts.Type, seen = new Set<ts.Type>()): boolean {
  return unionParts(type).some((part) => {
    if (seen.has(part)) return false;
    seen.add(part);
    const element = getArrayElementType(checker, part) ?? recordValueType(checker, part);
    if (element) return hasTypedLayout(checker, layoutRegistry, element, seen);
    return resolveTypedObjectLayout(checker, layoutRegistry, part) !== null;
  });
}

/** The `X` of a `Record<string, X>`, or null for a type with fields of its own. */
function recordValueType(checker: ts.TypeChecker, type: ts.Type): ts.Type | null {
  if (type.getProperties().length > 0) return null;
  return checker.getIndexTypeOfType(type, ts.IndexKind.String) ?? null;
}

// Two types with the same field names are still two types: what names a type inside itself is the type.
const TYPE_IDS = new WeakMap<ts.Type, number>();
let nextTypeId = 0;
function typeId(type: ts.Type): number {
  const known = TYPE_IDS.get(type) ?? nextTypeId++;
  TYPE_IDS.set(type, known);
  return known;
}

/** A generic type that grows inside itself (`Nest<Nest<T>>`) never closes: past this depth there is no schema. */
const MAX_SCHEMA_DEPTH = 64;

function buildTypedJsonSchema(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  type: ts.Type,
  around = new Map<ts.Type, JsonTypedOuter>(),
): JsonTypedSchema | null {
  const parts = unionParts(type);
  if (parts.length === 0) return null;
  if (parts.every(isStringLikeType)) return { kind: "string", key: "string" };
  if (parts.every(isNumberLikeType)) return { kind: "number", key: "number" };
  if (parts.every(isBooleanLikeType)) return { kind: "boolean", key: "boolean" };
  if (parts.every(isNullOnlyType)) return { kind: "null", key: "null" };
  if (parts.length === 1) type = parts[0]!;
  else {
    const union = buildTypedJsonUnion(checker, layoutRegistry, parts, around);
    if (union) return union;
  }

  const outer = around.get(type);
  if (outer) return { kind: "ref", key: `ref#${typeId(type)}`, target: outer };
  if (around.size >= MAX_SCHEMA_DEPTH) return null;
  const own: JsonTypedOuter = { schema: null };
  around.set(type, own);
  own.schema = buildComposedJsonSchema(checker, layoutRegistry, type, around);
  around.delete(type);
  return own.schema;
}

function buildComposedJsonSchema(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  type: ts.Type,
  around: Map<ts.Type, JsonTypedOuter>,
): JsonTypedOuter["schema"] {
  const elementType = getArrayElementType(checker, type), valueType = recordValueType(checker, type);
  const inside = elementType ?? valueType;
  if (inside) {
    const element = buildTypedJsonSchema(checker, layoutRegistry, inside, around);
    if (!element) return null;
    return elementType ? { kind: "array", key: `array<${element.key}>`, element } : { kind: "record", key: `record<${element.key}>`, element };
  }

  const layout = resolveTypedObjectLayout(checker, layoutRegistry, type);
  if (!layout) return null;
  const apparent = checker.getApparentType(type);
  const fields: Array<{ name: string; optional: boolean; schema: JsonTypedSchema }> = [];
  for (const field of layout.fields) {
    const symbol = checker.getPropertyOfType(apparent, field.name);
    const decl = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    if (!symbol || !decl) return null;
    const propertyType = checker.getTypeOfSymbolAtLocation(symbol, decl);
    const schema = buildTypedJsonSchema(checker, layoutRegistry, propertyType, around);
    if (!schema) return null;
    fields.push({
      name: field.name,
      optional: field.optional,
      schema,
    });
  }
  return {
    kind: "object",
    key: `object{${fields.map((field) => `${field.name}${field.optional ? "?" : ""}:${field.schema.key}`).join(";")}}`,
    layout,
    fields,
  };
}

/** The schema that a type inside itself stands for. */
function schemaOf(schema: JsonTypedSchema): Exclude<JsonTypedSchema, { kind: "ref" }> {
  if (schema.kind !== "ref") return schema;
  if (schema.target.schema === null) throw new Error("native:json: recursive schema used before it is complete");
  return schema.target.schema;
}

function makeTypedLayoutMeta(
  schema: Extract<JsonTypedSchema, { kind: "object" }>,
): IRTypedObjectLayoutMeta {
  return {
    layoutId: schema.layout.layoutId,
    fieldCount: schema.layout.fields.length,
    presenceWordCount: schema.layout.presenceWordCount,
    fields: schema.layout.fields.map((field) => ({
      layoutId: schema.layout.layoutId,
      field: field.name,
      fieldIndex: field.index,
      fieldOffset: field.offset,
      optional: field.optional,
      presenceWordOffset: field.presenceWordOffset,
      presenceBit: field.presenceBit,
      key: field.name,
      present: !field.optional,
    })),
  };
}

function hashSchemaKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function getSchemaStableId(
  schema: JsonTypedSchema,
  state: JsonTypedHelperState,
): string {
  const cached = state.schemaIdByKey.get(schema.key);
  if (cached) return cached;
  const stableId = hashSchemaKey(schema.key);
  state.schemaIdByKey.set(schema.key, stableId);
  return stableId;
}

function encodeTypedJsonSchemaBlob(schema: JsonTypedSchema, state: JsonTypedHelperState): string {
  const encodeNode = (node: JsonTypedSchema): string => {
    switch (node.kind) {
      case "string":
        return "S";
      case "number":
        return "N";
      case "boolean":
        return "B";
      case "null":
        return "Z";
      case "array":
        return `A(${encodeNode(node.element)})`;
      case "record":
        return `M(${encodeNode(node.element)})`;
      case "ref":
        return `R(${node.key})`;
      case "union":
        return `U(${node.members.map(encodeNode).join("|")})`;
      case "object":
        return `O(layoutBytes=${node.layout.fields.length * 8},presenceWords=${node.layout.presenceWordCount},fields=${node.fields.map((field, index) => {
          const layoutField = node.layout.fields[index]!;
          return `${field.name}@${layoutField.offset}:${field.optional ? "opt" : "req"}:${layoutField.presenceWordOffset ?? -1}:${layoutField.presenceBit ?? -1}:${encodeNode(field.schema)}`;
        }).join(",")})`;
    }
  };

  return `JTP1|${getSchemaStableId(schema, state)}|${encodeNode(schema)}`;
}

function buildFailStmt(message: string, loc?: SourceLoc): TopLevelStmt {
  return expr(call(JSON_TYPED_RUNTIME.failApi, [str(message, loc)], loc));
}

function createHelperState(): JsonTypedHelperState {
  return {
    nextId: 0,
    schemaIdByKey: new Map(),
    parserNameByKey: new Map(),
    entryNameByKey: new Map(),
    cloneNameByKey: new Map(),
    helpers: [],
  };
}

function makeMemberAccess(
  object: IRNode,
  property: string | IRNode,
  loc?: SourceLoc,
): Extract<IRNode, { kind: "MemberAccess" }> {
  return {
    kind: "MemberAccess",
    object,
    property,
    computed: typeof property !== "string",
    loc,
  };
}

function makeTypedFieldLoad(
  object: IRNode,
  layout: TypedObjectLayout,
  fieldIndex: number,
  loc?: SourceLoc,
): Extract<IRNode, { kind: "LoadField" }> {
  const field = layout.fields[fieldIndex]!;
  return {
    kind: "LoadField",
    object,
    layoutId: layout.layoutId,
    field: field.name,
    fieldIndex: field.index,
    fieldOffset: field.offset,
    optional: field.optional,
    presenceWordOffset: field.presenceWordOffset,
    presenceBit: field.presenceBit,
    loc,
  };
}

function makeTypedPresenceCheck(
  object: IRNode,
  layout: TypedObjectLayout,
  fieldIndex: number,
  loc?: SourceLoc,
): Extract<IRNode, { kind: "CheckPresence" }> {
  const field = layout.fields[fieldIndex]!;
  return {
    kind: "CheckPresence",
    object,
    layoutId: layout.layoutId,
    field: field.name,
    fieldIndex: field.index,
    fieldOffset: field.offset,
    optional: field.optional,
    presenceWordOffset: field.presenceWordOffset,
    presenceBit: field.presenceBit,
    loc,
  };
}

function makeTypedFieldStoreStmt(
  object: IRNode,
  layout: TypedObjectLayout,
  fieldIndex: number,
  value: IRNode,
  loc?: SourceLoc,
): TopLevelStmt {
  const field = layout.fields[fieldIndex]!;
  return expr({
    kind: "StoreField",
    object,
    value,
    layoutId: layout.layoutId,
    field: field.name,
    fieldIndex: field.index,
    fieldOffset: field.offset,
    optional: field.optional,
    presenceWordOffset: field.presenceWordOffset,
    presenceBit: field.presenceBit,
    loc,
  });
}

function makeTypedPresenceSetStmt(
  object: IRNode,
  layout: TypedObjectLayout,
  fieldIndex: number,
  loc?: SourceLoc,
): TopLevelStmt {
  const field = layout.fields[fieldIndex]!;
  return expr({
    kind: "SetPresence",
    object,
    layoutId: layout.layoutId,
    field: field.name,
    fieldIndex: field.index,
    fieldOffset: field.offset,
    optional: field.optional,
    presenceWordOffset: field.presenceWordOffset,
    presenceBit: field.presenceBit,
    loc,
  });
}

const CURSOR_ARGS = (): IRNode[] => [id("text"), id("textLength"), id("cursor")];

/** Reads `[a, b]` or `{"k": v}` into `out`: `item` reads one of them, and `open`/`close` are the characters around. */
function separatedItemsBody(open: string, close: string, out: IRNode, item: TopLevelStmt[]): TopLevelStmt[] {
  const what = open === "[" ? "array" : "object";
  const skip = (): TopLevelStmt => expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, CURSOR_ARGS()));
  const peek = (): IRNode => call(JSON_TYPED_RUNTIME.peekCursorApi, CURSOR_ARGS());
  const advance = (): TopLevelStmt => expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)]));
  const closes = num(close.charCodeAt(0));
  return [
    skip(),
    { kind: "if", condition: binary("strictNe", peek(), num(open.charCodeAt(0))), then: [buildFailStmt(`native:json typed parse expected ${what}`)] },
    decl("out", out),
    advance(),
    skip(),
    decl("done", num(0)),
    { kind: "if", condition: binary("strictEq", peek(), closes), then: [advance(), assign("done", num(1))] },
    {
      kind: "while",
      condition: binary("strictEq", id("done"), num(0)),
      body: [
        ...item,
        skip(),
        decl("code", peek()),
        {
          kind: "if",
          condition: binary("strictEq", id("code"), closes),
          then: [advance(), assign("done", num(1))],
          else: [
            { kind: "if", condition: binary("strictNe", id("code"), num(44)), then: [buildFailStmt(`native:json typed parse expected ',' or '${close}'`)] },
            advance(),
            skip(),
          ],
        },
      ],
    },
    { kind: "return", value: id("out") },
  ];
}

function ensureTypedJsonParserHelper(
  declared: JsonTypedSchema,
  state: JsonTypedHelperState,
): string {
  const schema = schemaOf(declared);
  const cached = state.parserNameByKey.get(schema.key);
  if (cached) return cached;
  const name = `__ntsc_json_parse_schema_value_${state.nextId++}`;
  state.parserNameByKey.set(schema.key, name);

  if (schema.kind === "string") {
    state.helpers.push({
      kind: "function",
      name,
      params: ["text", "textLength", "cursor"],
      paramTypes: ["string", "number", "object"],
      body: [
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        { kind: "return", value: call(JSON_TYPED_RUNTIME.parseStringCursorApi, [id("text"), id("textLength"), id("cursor")]) },
      ],
    });
    return name;
  }

  if (schema.kind === "number") {
    state.helpers.push({
      kind: "function",
      name,
      params: ["text", "textLength", "cursor"],
      paramTypes: ["string", "number", "object"],
      body: [
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        { kind: "return", value: call(JSON_TYPED_RUNTIME.parseNumberCursorApi, [id("text"), id("textLength"), id("cursor")]) },
      ],
    });
    return name;
  }

  if (schema.kind === "boolean") {
    state.helpers.push({
      kind: "function",
      name,
      params: ["text", "textLength", "cursor"],
      paramTypes: ["string", "number", "object"],
      body: [
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        decl("code", call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")])),
        {
          kind: "if",
          condition: binary("strictEq", id("code"), num(116)),
          then: [{ kind: "return", value: call(JSON_TYPED_RUNTIME.parseTrueCursorApi, [id("text"), id("cursor")]) }],
        },
        {
          kind: "if",
          condition: binary("strictEq", id("code"), num(102)),
          then: [{ kind: "return", value: call(JSON_TYPED_RUNTIME.parseFalseCursorApi, [id("text"), id("cursor")]) }],
        },
        buildFailStmt("native:json typed parse expected boolean"),
      ],
    });
    return name;
  }

  if (schema.kind === "null") {
    state.helpers.push({
      kind: "function",
      name,
      params: ["text", "textLength", "cursor"],
      paramTypes: ["string", "number", "object"],
      body: [
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        {
          kind: "if",
          condition: binary(
            "strictNe",
            call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")]),
            num(110),
          ),
          then: [buildFailStmt("native:json typed parse expected null")],
        },
        { kind: "return", value: call(JSON_TYPED_RUNTIME.parseNullCursorApi, [id("text"), id("cursor")]) },
      ],
    });
    return name;
  }

  if (schema.kind === "union") {
    const choices: TopLevelStmt[] = [];
    let last: TopLevelStmt = buildFailStmt(`native:json typed parse expected ${schema.members.map((member) => member.kind).join(" or ")}`);
    for (const member of schema.members) {
      const read: TopLevelStmt = { kind: "return", value: call(ensureTypedJsonParserHelper(member, state), [id("text"), id("textLength"), id("cursor")]) };
      // A number starts with a digit or a sign: whatever is left goes to it, and it refuses what is not one.
      if (member.kind === "number") { last = read; continue; }
      for (const code of JSON_FIRST_CODES[schemaOf(member).kind]) choices.push({ kind: "if", condition: binary("strictEq", id("code"), num(code)), then: [read] });
    }
    state.helpers.push({
      kind: "function",
      name,
      params: ["text", "textLength", "cursor"],
      paramTypes: ["string", "number", "object"],
      body: [
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        decl("code", call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")])),
        ...choices,
        last,
      ],
    });
    return name;
  }

  if (schema.kind === "array" || schema.kind === "record") {
    const value = call(ensureTypedJsonParserHelper(schema.element, state), CURSOR_ARGS());
    const body = schema.kind === "array"
      ? separatedItemsBody("[", "]", { kind: "ArrayLiteral", elements: [] }, [
          decl("parsedItem", value),
          expr(call(NATIVE_TS_ARRAY_INTRINSICS.pushNative, [id("out"), id("parsedItem")])),
        ])
      : separatedItemsBody("{", "}", { kind: "ObjectLiteral", properties: [] }, [
          decl("key", call(JSON_TYPED_RUNTIME.parseStringCursorApi, CURSOR_ARGS())),
          expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, CURSOR_ARGS())),
          {
            kind: "if",
            condition: binary("strictNe", call(JSON_TYPED_RUNTIME.peekCursorApi, CURSOR_ARGS()), num(58)),
            then: [buildFailStmt("native:json typed parse expected ':'")],
          },
          expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
          decl("parsedItem", value),
          expr(call(NATIVE_TS_JSON_INTRINSICS.plainSetPropertyApi, [id("out"), id("key"), id("parsedItem")])),
        ]);
    state.helpers.push({ kind: "function", name, params: ["text", "textLength", "cursor"], paramTypes: ["string", "number", "object"], body });
    return name;
  }

  const requiredLocals = new Map<string, string>();
  const body: TopLevelStmt[] = [
    expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
    {
      kind: "if",
      condition: binary(
        "strictNe",
        call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")]),
        num(123),
      ),
      then: [buildFailStmt("native:json typed parse expected object")],
    },
    expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
    expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
    decl("done", num(0)),
  ];

  for (let index = 0; index < schema.fields.length; index++) {
    const field = schema.fields[index]!;
    const valueName = `value_${index}`;
    body.push(decl(`seen_${index}`, num(0)));
    body.push(decl(valueName, undef()));
    if (!field.optional) requiredLocals.set(field.name, valueName);
  }

  body.push({
    kind: "if",
    condition: binary(
      "strictEq",
      call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")]),
      num(125),
    ),
    then: [
      expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
      assign("done", num(1)),
    ],
  });

  const loopBody: TopLevelStmt[] = [
    decl("key", call(JSON_TYPED_RUNTIME.parseStringCursorApi, [id("text"), id("textLength"), id("cursor")])),
    decl("keyLength", call(NATIVE_TS_STRING_INTRINSICS.lengthNative, [id("key")])),
    decl(
      "keyCode0",
      call(NATIVE_TS_STRING_INTRINSICS.byteAtNative, [id("key"), num(0)]),
    ),
    expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
    {
      kind: "if",
      condition: binary(
        "strictNe",
        call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")]),
        num(58),
      ),
      then: [buildFailStmt("native:json typed parse expected ':'")],
    },
    expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
    expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
    decl("handled", num(0)),
  ];

  for (let index = 0; index < schema.fields.length; index++) {
    const field = schema.fields[index]!;
    const fieldHelper = ensureTypedJsonParserHelper(field.schema, state);
    const fieldLength = field.name.length;
    // `keyCode0` is the first byte of the key, not its first character.
    const fieldCode0 = new TextEncoder().encode(field.name)[0] ?? -1;
    loopBody.push({
      kind: "if",
      condition: binary(
        "and",
        binary(
          "and",
          binary("strictEq", id("handled"), num(0)),
          binary("strictEq", id("keyLength"), num(fieldLength)),
        ),
        binary(
          "and",
          binary("strictEq", id("keyCode0"), num(fieldCode0)),
          call(JSON_TYPED_RUNTIME.stringEqApi, [id("key"), str(field.name)]),
        ),
      ),
      then: [
        {
          kind: "if",
          condition: binary("strictNe", id(`seen_${index}`), num(0)),
          then: [buildFailStmt(`native:json typed parse duplicate field "${field.name}"`)],
        },
        assign(`value_${index}`, call(fieldHelper, [id("text"), id("textLength"), id("cursor")])),
        expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
        assign(`seen_${index}`, num(1)),
        assign("handled", num(1)),
      ],
    });
  }

  loopBody.push({
    kind: "if",
    condition: binary("strictEq", id("handled"), num(0)),
    then: [buildFailStmt("native:json typed parse object contains unknown field")],
  });
  loopBody.push(decl("code", call(JSON_TYPED_RUNTIME.peekCursorApi, [id("text"), id("textLength"), id("cursor")])));
  loopBody.push({
    kind: "if",
    condition: binary("strictEq", id("code"), num(125)),
    then: [
      expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
      assign("done", num(1)),
    ],
    else: [
      {
        kind: "if",
        condition: binary("strictNe", id("code"), num(44)),
        then: [buildFailStmt("native:json typed parse expected ',' or '}'")],
      },
      expr(call(JSON_TYPED_RUNTIME.advanceCursorApi, [id("cursor"), num(1)])),
      expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
    ],
  });

  body.push({
    kind: "while",
    condition: binary("strictEq", id("done"), num(0)),
    body: loopBody,
  });

  for (let index = 0; index < schema.fields.length; index++) {
    const field = schema.fields[index]!;
    if (field.optional) continue;
    body.push({
      kind: "if",
      condition: binary("strictEq", id(`seen_${index}`), num(0)),
      then: [buildFailStmt(`native:json typed parse missing required field "${field.name}"`)],
    });
  }

  const initializer: IRObjectLiteral = {
    kind: "ObjectLiteral",
    properties: schema.layout.fields.map((field) => ({
      key: field.name,
      value: field.optional
        ? undef()
        : id(requiredLocals.get(field.name) ?? `value_${field.index}`),
    })),
    typedLayout: makeTypedLayoutMeta(schema),
  };
  body.push(decl("out", initializer));

  for (let index = 0; index < schema.fields.length; index++) {
    const field = schema.fields[index]!;
    if (!field.optional) continue;
    const layoutField = schema.layout.fields[index]!;
    body.push({
      kind: "if",
      condition: binary("strictNe", id(`seen_${index}`), num(0)),
      then: [
        expr({
          kind: "StoreField",
          object: id("out"),
          value: id(`value_${index}`),
          layoutId: schema.layout.layoutId,
          field: layoutField.name,
          fieldIndex: layoutField.index,
          fieldOffset: layoutField.offset,
          optional: layoutField.optional,
          presenceWordOffset: layoutField.presenceWordOffset,
          presenceBit: layoutField.presenceBit,
        }),
        expr({
          kind: "SetPresence",
          object: id("out"),
          layoutId: schema.layout.layoutId,
          field: layoutField.name,
          fieldIndex: layoutField.index,
          fieldOffset: layoutField.offset,
          optional: layoutField.optional,
          presenceWordOffset: layoutField.presenceWordOffset,
          presenceBit: layoutField.presenceBit,
        }),
      ],
    });
  }

  body.push({ kind: "return", value: id("out") });

  state.helpers.push({
    kind: "function",
    name,
    params: ["text", "textLength", "cursor"],
    paramTypes: ["string", "number", "object"],
    body,
  });
  return name;
}

/** A value with others inside, which a copy has to copy. */
function isComposed(schema: JsonTypedSchema): boolean {
  return schema.kind === "object" || schema.kind === "array" || schema.kind === "record" || schema.kind === "ref";
}

function buildCloneExpr(
  schema: JsonTypedSchema,
  source: IRNode,
  state: JsonTypedHelperState,
  loc?: SourceLoc,
): IRNode {
  switch (schema.kind) {
    case "string":
    case "number":
    case "boolean":
    case "null":
      return source;
    case "union":
      if (!schema.members.some(isComposed)) return source;
      return call(ensureTypedJsonCloneHelper(schema, state), [source], loc);
    default:
      return call(ensureTypedJsonCloneHelper(schema, state), [source], loc);
  }
}

function ensureTypedJsonCloneHelper(
  declared: JsonTypedSchema,
  state: JsonTypedHelperState,
): string {
  const schema = schemaOf(declared);
  const cached = state.cloneNameByKey.get(schema.key);
  if (cached) return cached;
  const schemaId = getSchemaStableId(schema, state);
  const name = `__ntsc_json_clone_schema_${schemaId}`;
  state.cloneNameByKey.set(schema.key, name);

  if (
    schema.kind === "string" ||
    schema.kind === "number" ||
    schema.kind === "boolean" ||
    schema.kind === "null"
  ) {
    state.helpers.push({
      kind: "function",
      name,
      params: ["source"],
      paramTypes: ["unknown"],
      body: [{ kind: "return", value: id("source") }],
    });
    return name;
  }

  if (schema.kind === "union") {
    const composed = schema.members.find(isComposed);
    state.helpers.push({
      kind: "function",
      name,
      params: ["source"],
      paramTypes: ["unknown"],
      body: [
        ...(composed
          ? [{ kind: "if" as const, condition: binary("strictNe", id("source"), { kind: "NullLiteral" }), then: [{ kind: "return" as const, value: buildCloneExpr(composed, id("source"), state) }] }]
          : []),
        { kind: "return", value: id("source") },
      ],
    });
    return name;
  }

  if (schema.kind === "array") {
    state.helpers.push({
      kind: "function",
      name,
      params: ["source"],
      paramTypes: ["array"],
      body: [
        decl("out", { kind: "ArrayLiteral", elements: [] }),
        decl("len", makeMemberAccess(id("source"), "length")),
        decl("i", num(0)),
        {
          kind: "while",
          condition: binary("lt", id("i"), id("len")),
          body: [
            decl("item", makeMemberAccess(id("source"), id("i"))),
            decl("clonedItem", buildCloneExpr(schema.element, id("item"), state)),
            expr(call(NATIVE_TS_ARRAY_INTRINSICS.pushNative, [id("out"), id("clonedItem")])),
            assign("i", binary("add", id("i"), num(1))),
          ],
        },
        { kind: "return", value: id("out") },
      ],
    });
    return name;
  }

  if (schema.kind === "record") {
    const value = call(NATIVE_TS_JSON_INTRINSICS.plainGetPropertyApi, [id("source"), id("key")]);
    state.helpers.push({
      kind: "function",
      name,
      params: ["source"],
      paramTypes: ["object"],
      body: [
        decl("out", { kind: "ObjectLiteral", properties: [] }),
        decl("keys", call(NATIVE_TS_JSON_INTRINSICS.objectKeysApi, [id("source")])),
        decl("i", num(0)),
        {
          kind: "while",
          condition: binary("lt", id("i"), makeMemberAccess(id("keys"), "length")),
          body: [
            decl("key", makeMemberAccess(id("keys"), id("i"))),
            decl("item", value),
            expr(call(NATIVE_TS_JSON_INTRINSICS.plainSetPropertyApi, [id("out"), id("key"), buildCloneExpr(schema.element, id("item"), state)])),
            assign("i", binary("add", id("i"), num(1))),
          ],
        },
        { kind: "return", value: id("out") },
      ],
    });
    return name;
  }

  const initializer: IRObjectLiteral = {
    kind: "ObjectLiteral",
    properties: schema.layout.fields.map((field, index) => ({
      key: field.name,
      value: field.optional
        ? undef()
        : buildCloneExpr(
            schema.fields[index]!.schema,
            makeTypedFieldLoad(id("source"), schema.layout, index),
            state,
          ),
    })),
    typedLayout: makeTypedLayoutMeta(schema),
  };

  const body: TopLevelStmt[] = [
    decl("out", initializer),
  ];

  for (let index = 0; index < schema.fields.length; index++) {
    const field = schema.fields[index]!;
    if (!field.optional) continue;
    body.push({
      kind: "if",
      condition: makeTypedPresenceCheck(id("source"), schema.layout, index),
      then: [
        makeTypedFieldStoreStmt(
          id("out"),
          schema.layout,
          index,
          buildCloneExpr(
            field.schema,
            makeTypedFieldLoad(id("source"), schema.layout, index),
            state,
          ),
        ),
        makeTypedPresenceSetStmt(id("out"), schema.layout, index),
      ],
    });
  }
  body.push({ kind: "return", value: id("out") });

  state.helpers.push({
    kind: "function",
    name,
    params: ["source"],
    paramTypes: ["object"],
    body,
  });
  return name;
}

function ensureTypedJsonEntryHelper(
  schema: JsonTypedSchema,
  state: JsonTypedHelperState,
): string {
  const cached = state.entryNameByKey.get(schema.key);
  if (cached) return cached;
  const parserName = ensureTypedJsonParserHelper(schema, state);
  const name = `__ntsc_json_parse_schema_cold_${getSchemaStableId(schema, state)}`;
  state.entryNameByKey.set(schema.key, name);
  state.helpers.push({
    kind: "function",
    name,
    params: ["text"],
    paramTypes: ["string"],
    body: [
      decl("textLength", call(NATIVE_TS_STRING_INTRINSICS.byteLengthNative, [id("text")])),
      decl("cursor", {
        kind: "ObjectLiteral",
        properties: [{ key: "index", value: num(0) }],
      }),
      decl("parsed", call(parserName, [id("text"), id("textLength"), id("cursor")])),
      expr(call(JSON_TYPED_RUNTIME.skipWsCursorApi, [id("text"), id("textLength"), id("cursor")])),
      decl(
        "end",
        member(id("cursor"), "index"),
      ),
      {
        kind: "if",
        condition: binary("strictNe", id("end"), id("textLength")),
        then: [buildFailStmt("native:json parse trailing content")],
      },
      { kind: "return", value: id("parsed") },
    ],
  });
  return name;
}

function transformNode(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  importedJsonNames: ReadonlySet<string>,
  helperState: JsonTypedHelperState,
  node: IRNode,
): IRNode {
  switch (node.kind) {
    case "Binary":
      return {
        ...node,
        left: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.left),
        right: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.right),
      };
    case "Unary":
      return {
        ...node,
        operand: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.operand),
      };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.condition),
        consequent: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.consequent),
        alternate: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.alternate),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.left),
        right: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.right),
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((exprNode) =>
          transformNode(checker, layoutRegistry, importedJsonNames, helperState, exprNode)
        ),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.tag),
        expressions: node.expressions.map((exprNode) =>
          transformNode(checker, layoutRegistry, importedJsonNames, helperState, exprNode)
        ),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(checker, layoutRegistry, importedJsonNames, helperState, property.value),
        })),
      };
    case "ArrayLiteral":
      return {
        ...node,
        elements: node.elements.map((element) =>
          transformNode(checker, layoutRegistry, importedJsonNames, helperState, element)
        ),
      };
    case "Closure":
      return {
        ...node,
        environment: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.environment),
      };
    case "AwaitExpression":
      return {
        ...node,
        operand: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.operand),
      };
    case "Call": {
      const astInfo = jsonCallOf(node, importedJsonNames);
      if (astInfo?.method === "stringify") {
        const stringifyArgs = node.args.map((arg) =>
          transformNode(checker, layoutRegistry, importedJsonNames, helperState, arg)
        );
        if (astInfo.call.arguments.length <= 1) {
          return {
            kind: "Call",
            callee: id(NATIVE_TS_JSON_INTRINSICS.stringifyApi, node.loc),
            args: stringifyArgs,
            loc: node.loc,
          };
        }
        return {
          kind: "Call",
          callee: id(NATIVE_TS_JSON_INTRINSICS.stringifyExtendedApi, node.loc),
          args: stringifyArgs,
          loc: node.loc,
        };
      }
      if (astInfo?.method === "parse") {
        const args = node.args.map((arg) =>
          transformNode(checker, layoutRegistry, importedJsonNames, helperState, arg)
        );
        if (astInfo.call.arguments.length > 1) {
          return call(NATIVE_TS_JSON_INTRINSICS.parseReviverApi, args, node.loc);
        }
        const typeArg = astInfo.call.typeArguments?.[0];
        if (typeArg) {
          const parsed = checker.getTypeFromTypeNode(typeArg);
          const schema = buildTypedJsonSchema(checker, layoutRegistry, parsed);
          if (!schema && hasTypedLayout(checker, layoutRegistry, parsed)) {
            const file = typeArg.getSourceFile(), at = file.getLineAndCharacterOfPosition(typeArg.getStart(file));
            throw new Error(
              `[strict] JSON.parse<T>: ${checker.typeToString(parsed)} tem parte que o parse tipado não sabe ler ` +
                `(aceita objetos fechados, listas, Record<string, X>, tipo que contém a si mesmo, string, number, boolean, null, uniões desses escalares e objeto ou lista que pode ser null) ` +
                `at ${file.fileName}:${at.line + 1}:${at.character + 1}`,
            );
          }
          if (schema) {
            const helperName = ensureTypedJsonEntryHelper(schema, helperState);
            if (schema.kind === "object") {
              ensureTypedJsonCloneHelper(schema, helperState);
              return call(
                NATIVE_TS_JSON_INTRINSICS.parseTypedNative,
                [
                  args[0] ?? str("", node.loc),
                  str(encodeTypedJsonSchemaBlob(schema, helperState), node.loc),
                ],
                node.loc,
              );
            }
            return call(helperName, args, node.loc);
          }
        }
        return call(NATIVE_TS_JSON_INTRINSICS.parseApi, args, node.loc);
      }
        return {
          ...node,
          callee: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.callee),
          args: node.args.map((arg) =>
            transformNode(checker, layoutRegistry, importedJsonNames, helperState, arg)
          ),
          thisArg: node.thisArg
            ? transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.thisArg)
            : undefined,
        };
      }
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? node.target
            : {
                ...node.target,
                object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.target.object),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.target.property),
              },
        value: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.value),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind !== "MemberAccess") return node;
      return {
        ...node,
        target: {
          ...node.target,
          object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.target.object),
          property:
            typeof node.target.property === "string"
              ? node.target.property
              : transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.target.property),
        },
      };
    case "LoadField":
      return {
        ...node,
        object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.object),
      };
    case "StoreField":
      return {
        ...node,
        object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.object),
        value: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.value),
      };
    case "MemberAccess":
      return {
        ...node,
        object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.object),
        property:
          typeof node.property === "string"
            ? node.property
            : transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.property),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return {
        ...node,
        object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, node.object),
      };
    default:
      return node;
  }
}

function transformStatement(
  checker: ts.TypeChecker,
  layoutRegistry: TypedObjectLayoutRegistry,
  importedJsonNames: ReadonlySet<string>,
  helperState: JsonTypedHelperState,
  stmt: TopLevelStmt,
): TopLevelStmt {
  switch (stmt.kind) {
    case "decl":
      return {
        ...stmt,
        initializer: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.initializer),
      };
    case "expr":
      return {
        ...stmt,
        ir: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.ir),
      };
    case "if":
      return {
        ...stmt,
        condition: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.condition),
        then: stmt.then.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
        else: stmt.else?.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "for":
      return {
        ...stmt,
        init: stmt.init.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
        condition: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.condition),
        update: stmt.update
          ? transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.update)
          : undefined,
        body: stmt.body.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.object),
        body: stmt.body.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.iterable),
        body: stmt.body.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.condition),
        body: stmt.body.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "switch":
      return {
        ...stmt,
        discriminant: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.discriminant),
        clauses: stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(checker, layoutRegistry, importedJsonNames, helperState, clause.value),
                body: clause.body.map((child) =>
                  transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
                ),
              }
            : {
                ...clause,
                body: clause.body.map((child) =>
                  transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
                ),
              },
        ),
      };
    case "try":
      return {
        ...stmt,
        tryBody: stmt.tryBody.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((child) =>
                transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
              ),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock?.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "throw":
      return {
        ...stmt,
        expression: transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.expression),
      };
    case "function":
      return {
        ...stmt,
        body: stmt.body.map((child) =>
          transformStatement(checker, layoutRegistry, importedJsonNames, helperState, child)
        ),
      };
    case "return":
      return {
        ...stmt,
        value: stmt.value
          ? transformNode(checker, layoutRegistry, importedJsonNames, helperState, stmt.value)
          : undefined,
      };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeJsonPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const importedJsonNames = collectImportedJsonNames(params.orderedSources);
  if (importedJsonNames.size === 0) return params.statements;
  const layoutRegistry = createTypedObjectLayoutRegistry();
  const helperState = createHelperState();
  const statements = params.statements.map((stmt) =>
    transformStatement(params.checker, layoutRegistry, importedJsonNames, helperState, stmt)
  );
  return [...helperState.helpers, ...statements];
}
