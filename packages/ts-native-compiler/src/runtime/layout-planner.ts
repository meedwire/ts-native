/**
 * Typed object layout planner for TS Native Strong.
 *
 * Produces deterministic field/presence metadata for closed structural object types.
 */
import ts from "typescript";

export interface TypedObjectFieldLayout {
  name: string;
  index: number;
  offset: number;
  optional: boolean;
  presenceBit?: number;
  presenceWordOffset?: number;
}

export interface TypedObjectLayout {
  layoutId: string;
  key: string;
  fields: TypedObjectFieldLayout[];
  presenceWordCount: number;
}

export interface TypedObjectLayoutRegistry {
  byId: Map<string, TypedObjectLayout>;
  byKey: Map<string, TypedObjectLayout>;
  layout: ValueSlotLayout;
}

/**
 * Geometria de slot do alvo. `presenceBits` e quantos bits UTEIS cabem numa palavra
 * de presenca — e a largura do Value em REGISTRADOR, nao o espacamento em memoria.
 * Em armv7 sao 32: um `lsl rD, rN, #32` nao existe em ARM32 (imediato de shift vai
 * ate 31), entao um objeto com mais de 32 campos opcionais gerava assembly invalido.
 */
export interface ValueSlotLayout {
  slotSize: number;
  presenceBits: number;
  payloadOffset: number;
}

export const LP64_SLOT_LAYOUT: ValueSlotLayout = Object.freeze({
  slotSize: 8,
  presenceBits: 64,
  payloadOffset: 32,
});

/** armv7 no layout compat: slots ainda espacados de 8, Value de 4 bytes. */
export const ILP32_COMPAT_SLOT_LAYOUT: ValueSlotLayout = Object.freeze({
  slotSize: 8,
  presenceBits: 32,
  payloadOffset: 32,
});

export function slotLayoutForArch(arch: string | undefined): ValueSlotLayout {
  return arch === "armv7" ? ILP32_COMPAT_SLOT_LAYOUT : LP64_SLOT_LAYOUT;
}

function hashLayoutKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function symbolIsOptional(symbol: ts.Symbol): boolean {
  if ((symbol.getFlags() & ts.SymbolFlags.Optional) !== 0) return true;
  for (const decl of symbol.getDeclarations() ?? []) {
    if (
      (ts.isPropertySignature(decl) ||
        ts.isPropertyDeclaration(decl) ||
        ts.isParameter(decl)) &&
      !!decl.questionToken
    ) {
      return true;
    }
  }
  return false;
}

function typeIsAnyLike(t: ts.Type): boolean {
  return (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
}

function isObjectLike(t: ts.Type): boolean {
  return (t.flags & ts.TypeFlags.Object) !== 0;
}

function stripNullishUnion(type: ts.Type): ts.Type | null {
  if (!type.isUnion()) return type;
  const nonNullish = type.types.filter(
    (part) =>
      (part.flags & ts.TypeFlags.Null) === 0 &&
      (part.flags & ts.TypeFlags.Undefined) === 0,
  );
  if (nonNullish.length !== 1) return null;
  return nonNullish[0] ?? null;
}

function getClosedObjectType(
  checker: ts.TypeChecker,
  input: ts.Type,
): ts.Type | null {
  const type = stripNullishUnion(input);
  if (!type || typeIsAnyLike(type) || !isObjectLike(type)) return null;
  const apparent = checker.getApparentType(type);
  if (
    checker.getIndexTypeOfType(apparent, ts.IndexKind.String) ||
    checker.getIndexTypeOfType(apparent, ts.IndexKind.Number)
  ) {
    return null;
  }
  const symbol = apparent.getSymbol() ?? apparent.aliasSymbol;
  if (symbol) {
    const decls = symbol.getDeclarations() ?? [];
    if (
      decls.length > 0 &&
      !decls.some((decl) => !decl.getSourceFile().isDeclarationFile)
    ) {
      // Ignore external/library types (ex.: lib.d.ts `Error`) nesta etapa.
      return null;
    }
  }
  return apparent;
}

/** The keys of `{ ...one, x }` in the order the object gets them: a key already in `one` keeps its place there. */
function spreadLiteralKeys(checker: ts.TypeChecker, type: ts.Type): string[] {
  const literal = type.getSymbol()?.declarations?.find(ts.isObjectLiteralExpression);
  if (literal === undefined || !literal.properties.some(ts.isSpreadAssignment)) return [];
  return literal.properties.flatMap((property) => ts.isSpreadAssignment(property)
    ? orderedProperties(checker, checker.getApparentType(checker.getNonNullableType(checker.getTypeAtLocation(property.expression)))).map((field) => field.name)
    : [checker.getSymbolAtLocation(property.name)?.name ?? property.name.getText()]);
}

function orderedProperties(
  checker: ts.TypeChecker,
  type: ts.Type,
): Array<{ name: string; optional: boolean }> {
  // `{ __proto__: v }` sets the prototype: it is not a field of the object.
  const props = checker.getPropertiesOfType(type).filter((symbol) => symbol.getName() !== "__proto__");
  const entries = props.map((symbol, index) => {
    const starts = (symbol.getDeclarations() ?? [])
      .map((decl) => decl.getStart())
      .filter((value) => Number.isFinite(value));
    const start = starts.length > 0 ? Math.min(...starts) : Number.MAX_SAFE_INTEGER;
    return {
      symbol,
      name: symbol.getName(),
      optional: symbolIsOptional(symbol),
      start,
      index,
    };
  });
  const spreadKeys = spreadLiteralKeys(checker, type);
  const place = (name: string): number => { const at = spreadKeys.indexOf(name); return at < 0 ? spreadKeys.length : at; };
  entries.sort((a, b) => {
    const places = place(a.name) - place(b.name);
    if (places !== 0) return places;
    if (a.start !== b.start) return a.start - b.start;
    return a.index - b.index;
  });
  return entries.map((entry) => ({
    name: entry.name,
    optional: entry.optional,
  }));
}

/**
 * Each field as optional mark, name length and name: a plain join was
 * ambiguous (`{ "a|b": x }` and `{ a, b }`, or a field named `"a?"` and an
 * optional `a`, shared one layout and read each other's slots).
 */
function buildLayoutKey(fields: Array<{ name: string; optional: boolean }>): string {
  return fields.map((field) => `${field.optional ? "?" : "!"}${field.name.length}:${field.name}`).join("|");
}

function buildLayout(
  key: string,
  fields: Array<{ name: string; optional: boolean }>,
  layout: ValueSlotLayout,
): TypedObjectLayout {
  const optionalCount = fields.filter((field) => field.optional).length;
  const presenceWordCount = Math.ceil(optionalCount / layout.presenceBits);
  const presenceBytes = presenceWordCount * layout.slotSize;
  const layoutId = `layout:${hashLayoutKey(key)}`;
  let optionalIndex = 0;
  const resolvedFields: TypedObjectFieldLayout[] = fields.map((field, index) => {
    const baseOffset = layout.payloadOffset + presenceBytes + index * layout.slotSize;
    if (!field.optional) {
      return {
        name: field.name,
        index,
        offset: baseOffset,
        optional: false,
      };
    }
    const bit = optionalIndex % layout.presenceBits;
    const wordIndex = Math.floor(optionalIndex / layout.presenceBits);
    optionalIndex += 1;
    return {
      name: field.name,
      index,
      offset: baseOffset,
      optional: true,
      presenceBit: bit,
      presenceWordOffset: layout.payloadOffset + wordIndex * layout.slotSize,
    };
  });
  return {
    layoutId,
    key,
    fields: resolvedFields,
    presenceWordCount,
  };
}

export function createTypedObjectLayoutRegistry(
  layout: ValueSlotLayout = LP64_SLOT_LAYOUT,
): TypedObjectLayoutRegistry {
  return {
    byId: new Map(),
    byKey: new Map(),
    layout,
  };
}

export function resolveTypedObjectLayout(
  checker: ts.TypeChecker,
  registry: TypedObjectLayoutRegistry,
  inputType: ts.Type,
): TypedObjectLayout | null {
  const objectType = getClosedObjectType(checker, inputType);
  if (!objectType) return null;
  const fields = orderedProperties(checker, objectType);
  if (fields.length === 0) return null;
  const key = buildLayoutKey(fields);
  const cached = registry.byKey.get(key);
  if (cached) return cached;
  const layout = buildLayout(key, fields, registry.layout);
  registry.byKey.set(key, layout);
  registry.byId.set(layout.layoutId, layout);
  return layout;
}

export function resolveFieldLayout(
  layout: TypedObjectLayout,
  fieldName: string,
): TypedObjectFieldLayout | null {
  for (const field of layout.fields) {
    if (field.name === fieldName) return field;
  }
  return null;
}
