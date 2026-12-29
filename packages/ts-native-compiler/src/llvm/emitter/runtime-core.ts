/**
 * Canonical runtime-core helpers for heap references and property access.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * Does not perform architecture branching; heap layout stays behind AssemblyBuilder.
 */
import { emitListIsThere } from "./absent-list.ts";
import { listedKeys } from "../../ir/accessor-pair.ts";
import { isPrivateKey } from "../../ir/private-key.ts";
import { writtenOrder } from "../../ir/object-literal.ts";
import type {
  IRArrayLiteral,
  IRFieldLayoutRef,
  IRNode,
  IRObjectLiteral,
  IRTypedFieldDispatch,
} from "../../ir/nodes.ts";
import type { EmitterContext, Symtab } from "./context.ts";
import { emitNullishFlag, emitStringOut, emitTruthyFlag } from "./value-tags.ts";
import { allocFrameSlot, loadSlot, storeSlot } from "./slots.ts";
import { emitRaiseStoredException } from "./statements-exceptions.ts";
import {
  createObjectShapeHint,
  createRuntimeShapeDescriptor,
  findShapeHintProperty,
  resolveNumericPropertyIndex,
} from "../../runtime/core-shapes.ts";
import {
  CLASS_METHOD_HOME_SLOT,
  FUNCTION_SLOTS,
  FunctionHeapFlags,
  HeapKind,
  RUNTIME_CORE_SYMBOLS,
  type RuntimeArrayLiteralHint,
  type RuntimeObjectShapeHint,
  type RuntimeShapeDescriptor,
} from "../../runtime/core-types.ts";
import { builtinErrorIndex, NATIVE_TS_JSON_INTRINSICS } from "../../features/ts/catalog.ts";
import { VALUE_FALSE, VALUE_NULL, VALUE_TRUE, VALUE_UNDEFINED, boxIntImmediate } from "../../runtime/value-core.ts";
import { staticNumberLabel } from "./number-lane.ts";
import {
  needsHeapCoreRuntime,
  needsIndexReadHelper,
} from "../../runtime/core-heap.ts";
import { emitStaticStringValue, getOrCreateStaticStringObject } from "../../runtime/string-core.ts";

// F3 v5 — inline cache do get_property (doc 08/09): tabela BSS direct-mapped
// (shapePtr, keyPtr-da-shape) → índice de shape-key. 512 entries × 32B = 16KiB.
const GETPROP_IC_TABLE_LABEL = "_ntsc_getprop_ic";
const GETPROP_IC_TABLE_SLOTS = 2048;
const GETPROP_IC_ENTRY_SHIFT = 5; // 32B por entry
const GETPROP_IC_TABLE_BYTES = GETPROP_IC_TABLE_SLOTS << GETPROP_IC_ENTRY_SHIFT;
/** The first word of a site that has seen no object: no shape has this address, and no value without a shape has it. */
const PROPERTY_SITE_EMPTY = 1;

interface StaticPropertyResolution {
  mode: "shape-slot" | "array-slot" | "array-length";
  descriptor?: RuntimeShapeDescriptor;
  index?: number;
  valueHint?: IRNode;
}

interface PropertyKeyOptions {
  forceStringKey?: boolean;
  /** Already evaluated Value; its owner preserves it across the read/write pair. */
  keyValueReg?: string;
}

function getTypedDispatchFromAccess(
  accessNode: IRNode | null,
): IRTypedFieldDispatch | null {
  if (!accessNode) return null;
  if (accessNode.kind === "MemberAccess") {
    return accessNode.typedDispatch ?? null;
  }
  return null;
}

function emitTypedFieldLoad(
  ctx: EmitterContext,
  objectReg: string,
  field: IRFieldLayoutRef,
): string {
  const out = ctx.asm.temp();
  if (field.optional && typeof field.presenceWordOffset === "number" && typeof field.presenceBit === "number") {
    const present = ctx.asm.temp();
    ctx.asm.testPresenceBit(
      present,
      objectReg,
      field.presenceWordOffset,
      field.presenceBit,
    );
    const id = ctx.ifLabelCounter++;
    const presentLabel = `.L_rtcore_typed_present_${id}`;
    const doneLabel = `.L_rtcore_typed_done_${id}`;
    ctx.asm.jumpIfNonZero(present, presentLabel);
    ctx.asm.emitUndefinedValue(out);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(presentLabel);
    ctx.asm.loadFieldSlot(out, objectReg, field.fieldOffset);
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.releaseTemp(present);
    return out;
  }
  ctx.asm.loadFieldSlot(out, objectReg, field.fieldOffset);
  return out;
}

/**
 * The typed dispatch compares the key's string bytes. A key that is not known
 * to be a string (a union with a number literal) goes by name instead, which
 * converts it as a property key.
 */
function typedDispatchKeyIsString(ctx: EmitterContext, property: string | IRNode, dispatch: IRTypedFieldDispatch): boolean {
  if (typeof property === "string" || dispatch.textKey === true) return true;
  if (property.kind === "StringLiteral") return true;
  return ctx.inferVarType(property) === "string";
}

function emitTypedDispatchRead(
  ctx: EmitterContext,
  objectReg: string,
  property: string | IRNode,
  dispatch: IRTypedFieldDispatch,
  symtab: Symtab,
  keyValueReg?: string,
): string {
  if (dispatch.cases.length === 0) {
    const out = ctx.asm.temp();
    ctx.asm.emitUndefinedValue(out);
    return out;
  }

  if (typeof property === "string") {
    const direct = dispatch.cases.find((entry) => entry.field === property);
    if (!direct) {
      const out = ctx.asm.temp();
      ctx.asm.emitUndefinedValue(out);
      return out;
    }
    return emitTypedFieldLoad(ctx, objectReg, direct);
  }

  if (property.kind === "StringLiteral") {
    const direct = dispatch.cases.find((entry) => entry.field === property.value);
    if (!direct) {
      const out = ctx.asm.temp();
      ctx.asm.emitUndefinedValue(out);
      return out;
    }
    return emitTypedFieldLoad(ctx, objectReg, direct);
  }

  const keyValue = keyValueReg ?? ctx.emitExpr(property, symtab);
  if (!typedDispatchKeyIsString(ctx, property, dispatch)) {
    if (!keyValueReg) ctx.asm.releaseTemp(keyValue);
    throw new Error("[emit] Typed dispatch requires string key" + (property.loc ? ` at ${property.loc.file}:${property.loc.line}:${property.loc.column}` : ""));
  }
  const keyPtr = ctx.asm.temp();
  ctx.asm.loadStringDataPtr(keyPtr, keyValue);
  const keyPtrSlot = allocFrameSlot(ctx);
  storeSlot(ctx, keyPtrSlot, keyPtr);
  ctx.asm.releaseTemp(keyPtr);

  const out = ctx.asm.temp();
  const id = ctx.ifLabelCounter++;
  const doneLabel = `.L_rtcore_typed_dispatch_done_${id}`;
  const defaultLabel = `.L_rtcore_typed_dispatch_default_${id}`;
  const caseLabels = dispatch.cases.map((_, index) => `.L_rtcore_typed_dispatch_case_${id}_${index}`);

  for (let i = 0; i < dispatch.cases.length; i++) {
    const field = dispatch.cases[i]!;
    const keyLabel = ctx.asm.addData(field.field);
    const expected = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(expected, keyLabel);
    loadSlot(ctx, ctx.asm.arg(0), keyPtrSlot);
    ctx.asm.mov(ctx.asm.arg(1), expected);
    ctx.asm.call("strcmp");
    ctx.asm.jumpIfZero(ctx.asm.returnReg, caseLabels[i]!);
    ctx.asm.releaseTemp(expected);
  }
  ctx.asm.jump(defaultLabel);

  for (let i = 0; i < dispatch.cases.length; i++) {
    const field = dispatch.cases[i]!;
    ctx.asm.emitLabel(caseLabels[i]!);
    const loaded = emitTypedFieldLoad(ctx, objectReg, field);
    ctx.asm.mov(out, loaded);
    ctx.asm.releaseTemp(loaded);
    ctx.asm.jump(doneLabel);
  }

  ctx.asm.emitLabel(defaultLabel);
  ctx.asm.emitUndefinedValue(out);
  ctx.asm.emitLabel(doneLabel);
  if (!keyValueReg) ctx.asm.releaseTemp(keyValue);
  return out;
}

/**
 * The typed read of an object that may have another layout: a structural type
 * holds wider objects too, and the offsets are those of the type alone. Another
 * shape is read by name, as `LoadField` does (KNOWN_ISSUES §178).
 */
function emitGuardedDispatchRead(
  ctx: EmitterContext,
  accessNode: IRNode | null,
  objectReg: string,
  objectNode: IRNode,
  property: string | IRNode,
  dispatch: IRTypedFieldDispatch,
  symtab: Symtab,
  options: PropertyKeyOptions,
): string {
  const shape = dispatch.cases[0];
  if (!shape?.shapeKeys || shape.shapeKeys.length === 0) {
    return emitTypedDispatchRead(ctx, objectReg, property, dispatch, symtab, options.keyValueReg);
  }
  const outSlot = allocFrameSlot(ctx);
  const id = ctx.ifLabelCounter++;
  const fastLabel = `.L_rtcore_dispatch_shape_ok_${id}`;
  const doneLabel = `.L_rtcore_dispatch_shape_done_${id}`;
  const matches = emitTypedLayoutShapeMatch(ctx, objectReg, shape.shapeKeys, shape.shapePresence ?? []);
  ctx.asm.jumpIfNonZero(matches, fastLabel);
  ctx.asm.releaseTemp(matches);
  const slow = emitFallbackPropertyRead(ctx, accessNode, objectReg, objectNode, property, symtab, { ...options, forceStringKey: true });
  storeSlot(ctx, outSlot, slow);
  ctx.asm.releaseTemp(slow);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(fastLabel);
  const fast = emitTypedDispatchRead(ctx, objectReg, property, dispatch, symtab, options.keyValueReg);
  storeSlot(ctx, outSlot, fast);
  ctx.asm.releaseTemp(fast);
  ctx.asm.emitLabel(doneLabel);
  const out = ctx.asm.temp();
  loadSlot(ctx, out, outSlot);
  return out;
}

function emitTypedDispatchWrite(
  ctx: EmitterContext,
  objectReg: string,
  property: string | IRNode,
  dispatch: IRTypedFieldDispatch,
  symtab: Symtab,
  valueReg: string,
  keyValueReg?: string,
): boolean {
  if (dispatch.cases.length === 0) return false;

  const storeField = (field: IRFieldLayoutRef): void => {
    ctx.asm.storeFieldSlot(objectReg, field.fieldOffset, valueReg);
    if (field.optional && typeof field.presenceWordOffset === "number" && typeof field.presenceBit === "number") {
      ctx.asm.setPresenceBit(objectReg, field.presenceWordOffset, field.presenceBit);
    }
  };

  if (typeof property === "string") {
    const direct = dispatch.cases.find((entry) => entry.field === property);
    if (!direct) return false;
    storeField(direct);
    return true;
  }

  if (property.kind === "StringLiteral") {
    const direct = dispatch.cases.find((entry) => entry.field === property.value);
    if (!direct) return false;
    storeField(direct);
    return true;
  }

  const valueSlot = allocFrameSlot(ctx);
  storeSlot(ctx, valueSlot, valueReg);
  const keyValue = keyValueReg ?? ctx.emitExpr(property, symtab);
  if (!typedDispatchKeyIsString(ctx, property, dispatch)) {
    if (!keyValueReg) ctx.asm.releaseTemp(keyValue);
    throw new Error("[emit] Typed dispatch requires string key" + (property.loc ? ` at ${property.loc.file}:${property.loc.line}:${property.loc.column}` : ""));
  }
  const keyPtr = ctx.asm.temp();
  ctx.asm.loadStringDataPtr(keyPtr, keyValue);
  const keyPtrSlot = allocFrameSlot(ctx);
  storeSlot(ctx, keyPtrSlot, keyPtr);
  ctx.asm.releaseTemp(keyPtr);

  const id = ctx.ifLabelCounter++;
  const doneLabel = `.L_rtcore_typed_store_done_${id}`;
  const defaultLabel = `.L_rtcore_typed_store_default_${id}`;
  const caseLabels = dispatch.cases.map((_, index) => `.L_rtcore_typed_store_case_${id}_${index}`);

  for (let i = 0; i < dispatch.cases.length; i++) {
    const field = dispatch.cases[i]!;
    const keyLabel = ctx.asm.addData(field.field);
    const expected = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(expected, keyLabel);
    loadSlot(ctx, ctx.asm.arg(0), keyPtrSlot);
    ctx.asm.mov(ctx.asm.arg(1), expected);
    ctx.asm.call("strcmp");
    ctx.asm.jumpIfZero(ctx.asm.returnReg, caseLabels[i]!);
    ctx.asm.releaseTemp(expected);
  }
  ctx.asm.jump(defaultLabel);

  for (let i = 0; i < dispatch.cases.length; i++) {
    const field = dispatch.cases[i]!;
    ctx.asm.emitLabel(caseLabels[i]!);
    loadSlot(ctx, valueReg, valueSlot);
    storeField(field);
    ctx.asm.jump(doneLabel);
  }

  ctx.asm.emitLabel(defaultLabel);
  ctx.asm.emitLabel(doneLabel);
  if (!keyValueReg) ctx.asm.releaseTemp(keyValue);
  return true;
}

export function registerObjectShapeHint(
  ctx: EmitterContext,
  slot: string,
  literal: IRObjectLiteral,
): void {
  ctx.shapeHintBySlot.set(slot, createObjectShapeHint(literal));
}

export function registerArrayLiteralHint(
  ctx: EmitterContext,
  slot: string,
  literal: IRArrayLiteral,
): void {
  const hint: RuntimeArrayLiteralHint = {
    kind: "array",
    elements: [...literal.elements],
  };
  ctx.arrayLiteralHintBySlot.set(slot, hint);
}

export function clearRuntimeValueHints(
  ctx: EmitterContext,
  slot: string,
): void {
  ctx.shapeHintBySlot.delete(slot);
  ctx.arrayLiteralHintBySlot.delete(slot);
}

export function registerFunctionEnvShapeHint(
  ctx: EmitterContext,
  functionName: string,
  environmentNode: IRNode,
  symtab: Symtab,
): void {
  if (ctx.receiverMembers.has(functionName)) return;
  const classEnvPrefix =
    functionName.startsWith("__class_method_") ||
    functionName.startsWith("__class_ctor_") ||
    functionName.startsWith("__class_field_init_");

  const outerHint = getShapeHintForNode(ctx, environmentNode, symtab);
  const hint = classEnvPrefix
    ? createObjectShapeHint({
        kind: "ObjectLiteral",
        properties: [
          { key: "this", value: { kind: "UndefinedLiteral" } },
          { key: "super", value: { kind: "UndefinedLiteral" } },
          {
            key: "outer",
            value: outerHint
              ? {
                  kind: "ObjectLiteral",
                  properties: outerHint.properties.map((property) => ({
                    key: property.key,
                    value: property.value,
                  })),
                }
              : { kind: "UndefinedLiteral" },
          },
        ],
      })
    : outerHint;
  if (!hint) return;
  ctx.functionEnvShapeHints.set(functionName, hint);
}

/**
 * `record.k = value` into a lexical environment record (`_env`, `_env_local_N`,
 * `__env_block_N`; the names the lowering gives them, lexical-scopes.ts):
 * a captured binding lives there, so the record's hint has to follow it. A
 * class stored in the record stays known at `new record.k(...)` (its instance
 * layout and constructor); any other value written over a known class makes
 * the property unknown again.
 */
const ENVIRONMENT_RECORD_NAME = /^(?:_env|_env_local_\d+|__env_block_\d+)$/;

export function rememberEnvironmentPropertyHint(
  ctx: EmitterContext,
  target: IRNode,
  value: IRNode,
  symtab: Symtab,
): void {
  if (target.kind !== "MemberAccess" || target.computed || typeof target.property !== "string") return;
  if (target.object.kind !== "Identifier" || !ENVIRONMENT_RECORD_NAME.test(target.object.name)) return;
  const slot = symtab.get(target.object.name);
  if (!slot) return;
  const hint = ctx.shapeHintBySlot.get(slot);
  if (!hint) return;
  const found = findShapeHintProperty(hint, target.property);
  if (!found) return;
  const isClass = (node: IRNode): boolean =>
    node.kind === "ObjectLiteral" &&
    node.properties.some((property) =>
      property.key === "__classKind" && property.value.kind === "StringLiteral" && property.value.value === "class");
  const storesClass = isClass(value);
  if (!storesClass && !isClass(found.value)) return;
  const known: IRNode = storesClass ? value : { kind: "UndefinedLiteral" };
  ctx.shapeHintBySlot.set(slot, {
    ...hint,
    properties: hint.properties.map((property, index) =>
      index === found.index ? { key: property.key, value: known } : property),
  });
}

export function getShapeHintForNode(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
): RuntimeObjectShapeHint | null {
  if (node.kind === "ObjectLiteral") {
    return createObjectShapeHint(node);
  }
  if (node.kind === "Identifier") {
    const slot = symtab.get(node.name);
    if (!slot) return null;
    return ctx.shapeHintBySlot.get(slot) ?? null;
  }
  if (
    node.kind === "MemberAccess" &&
    typeof node.property === "string"
  ) {
    const parentHint = getShapeHintForNode(ctx, node.object, symtab);
    if (!parentHint) return null;
    const prop = findShapeHintProperty(parentHint, node.property);
    if (!prop || prop.value.kind !== "ObjectLiteral") return null;
    return createObjectShapeHint(prop.value);
  }
  return null;
}

export function getArrayHintForNode(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
): RuntimeArrayLiteralHint | null {
  if (node.kind === "ArrayLiteral") {
    return { kind: "array", elements: [...node.elements] };
  }
  if (node.kind === "Identifier") {
    const slot = symtab.get(node.name);
    if (!slot) return null;
    return ctx.arrayLiteralHintBySlot.get(slot) ?? null;
  }
  return null;
}

function ensureShapeDescriptorEmitted(
  ctx: EmitterContext,
  descriptor: RuntimeShapeDescriptor,
): RuntimeShapeDescriptor {
  const cached = ctx.emittedShapeDescriptors.get(descriptor.id);
  if (cached) return cached;

  const listed = ctx.functionNames.has(ACCESSOR_RUNTIME.pair) ? listedKeys(descriptor.properties) : descriptor.properties;
  const keyEntries = descriptor.properties.map((property, index) => {
    const keyLabel = ctx.asm.addData(property);
    const seen = listed[index] ?? null;
    // The code that knows the name finds the slot by its text; what lists the keys finds no string here and passes over it.
    if (seen === null || isPrivateKey(property)) {
      ctx.runtimeHiddenKeysUsed = true;
      return { keyLabel, keyObjectLabel: null };
    }
    const keyObject = getOrCreateStaticStringObject(ctx, seen);
    return { keyLabel, keyObjectLabel: keyObject.objectLabel };
  });
  const hasOptionalFields = descriptor.presence.some((field) => field !== null);
  const presenceLabel = `${descriptor.label}_presence`;
  const chunk = [
    ctx.asm.dataSlotAlign(),
    `${descriptor.label}:`,
    ctx.asm.dataSlotInt(descriptor.properties.length),
    ...keyEntries.flatMap(({ keyLabel, keyObjectLabel }) => [
      ctx.asm.dataSlotPtr(keyLabel),
      keyObjectLabel === null ? ctx.asm.dataSlotInt(0) : ctx.asm.dataSlotPtr(keyObjectLabel),
    ]),
    hasOptionalFields ? ctx.asm.dataSlotPtr(presenceLabel) : ctx.asm.dataSlotInt(0),
    ...(hasOptionalFields ? [
      `${presenceLabel}:`,
      ...descriptor.presence.flatMap((field) => [
        ctx.asm.dataSlotInt(field?.wordOffset ?? -1),
        ctx.asm.dataSlotInt(field?.bit ?? 0),
      ]),
    ] : []),
  ].join("\n");
  ctx.asm.addCustomData(chunk);
  ctx.emittedShapeDescriptors.set(descriptor.id, descriptor);
  return descriptor;
}

function propertyToStringKey(property: string | IRNode): string | null {
  if (typeof property === "string") return property;
  if (property.kind === "StringLiteral") return property.value;
  const index = resolveNumericPropertyIndex(property);
  return index == null ? null : String(index);
}

function resolveStaticProperty(
  ctx: EmitterContext,
  accessNode: IRNode | null,
  objectNode: IRNode,
  property: string | IRNode,
  symtab: Symtab,
): StaticPropertyResolution | null {
  const arrayHint = getArrayHintForNode(ctx, objectNode, symtab);
  const numericIndex = resolveNumericPropertyIndex(property);
  const inferredObjectType = ctx.inferVarType(objectNode);
  if (
    propertyToStringKey(property) === "length" &&
    (arrayHint || inferredObjectType === "array" ||
      (accessNode?.kind === "MemberAccess" && accessNode.receiverType === "array"))
  ) {
    return { mode: "array-length" };
  }
  if (arrayHint) {
    if (
      numericIndex != null &&
      numericIndex >= 0 &&
      numericIndex < arrayHint.elements.length
    ) {
      return {
        mode: "array-slot",
        index: numericIndex,
        valueHint: arrayHint.elements[numericIndex],
      };
    }
  }

  const shapeHint = getShapeHintForNode(ctx, objectNode, symtab);
  const key = propertyToStringKey(property);
  if (shapeHint && key != null) {
    if (!shapeHint.typedLayoutId) {
      const prop = findShapeHintProperty(shapeHint, key);
      if (prop) {
        return {
          mode: "shape-slot",
          descriptor: ensureShapeDescriptorEmitted(ctx, shapeHint.descriptor),
          index: prop.index,
          valueHint: prop.value,
        };
      }
    }
  }

  return null;
}

/** A computed key that is neither a literal nor of an inferred string/number type. */
function isDynamicKey(ctx: EmitterContext, property: string | IRNode, options: PropertyKeyOptions): boolean {
  if (typeof property === "string" || options.forceStringKey) return false;
  if (property.kind === "StringLiteral" || property.kind === "Literal") return false;
  if (resolveNumericPropertyIndex(property) != null) return false;
  return ctx.inferVarType(property) === "unknown";
}

/**
 * Compares an object's shape with a typed layout's (KNOWN_ISSUES §178): a raw
 * flag, nonzero when the value is a heap reference allocated with that layout's
 * descriptor. A primitive (tagged integer, immediate) is zero without reading
 * memory, so the access takes the by-name path.
 */
export function emitTypedLayoutShapeMatch(
  ctx: EmitterContext,
  objectReg: string,
  keys: readonly string[],
  presence: ReadonlyArray<{ wordOffset: number; bit: number } | null>,
): string {
  const descriptor = ensureShapeDescriptorEmitted(ctx, createRuntimeShapeDescriptor(keys, presence));
  const flag = ctx.asm.temp();
  const notRefLabel = `.L_typed_shape_not_ref_${ctx.ifLabelCounter++}`;
  ctx.asm.isRefValue(flag, objectReg);
  ctx.asm.jumpIfZero(flag, notRefLabel);
  ctx.asm.cmpHeapShape(flag, objectReg, descriptor.label);
  ctx.asm.emitLabel(notRefLabel);
  return flag;
}

/** The same comparison as a branch: to `hit` for that layout, to `miss` for a value that is not a reference; another shape falls through. */
export function emitTypedLayoutBranch(
  ctx: EmitterContext,
  objectReg: string,
  keys: readonly string[],
  presence: ReadonlyArray<{ wordOffset: number; bit: number } | null>,
  hit: string,
  miss: string,
): void {
  ctx.asm.branchOnHeapShape(objectReg, ensureShapeDescriptorEmitted(ctx, createRuntimeShapeDescriptor(keys, presence)).label, hit, miss);
}

/**
 * Caminho rapido INLINE de `obj[i]` para array com indice inteiro dentro do limite:
 * o mesmo teste do helper `ntsc_get_index` (ref -> HeapKind.Array -> 0 <= i < length ->
 * elemento), sem a chamada. Chamar o helper custava prologo + quadro + 3 stores para
 * ~12 instrucoes de trabalho util (medido: ~50% do tempo de `nums[j]`). Entrada: objeto em
 * arg0, indice CRU em `indexReg`. Resultado em returnReg e salto para `doneLabel`; qualquer
 * outro caso (nao-array, negativo, fora do limite) cai em `slowLabel`, que fica logo
 * adiante e chama o helper com os mesmos registradores. So arg-regs (o pool de temps nao
 * entra: armadilha das reversoes do inline cache).
 */
function emitInlineArrayIndexRead(
  ctx: EmitterContext,
  indexReg: string,
  doneLabel: string,
): void {
  const slowLabel = `.L_rtcore_index_inline_slow_${ctx.labelCounter++}`;
  const object = ctx.asm.arg(0);
  const flag = ctx.asm.arg(2);
  const konst = ctx.asm.arg(3);
  // isRefValue/loadHeapKind usam scratch interno em r0-r3/x0-x7 e PODEM sobrescrever
  // arg1 (o indice): ele fica num registrador de variavel (callee-saved, fora do pool) e
  // volta para arg1 no caminho lento. So `object` (arg0) e `flag` sobrevivem a eles.
  const index = ctx.asm.allocVarReg();
  ctx.asm.mov(index, indexReg);
  ctx.asm.isRefValue(flag, object);
  ctx.asm.jumpIfZero(flag, slowLabel);
  ctx.asm.loadHeapKind(flag, object);
  ctx.asm.movImm(konst, HeapKind.Array);
  ctx.asm.cmp(flag, flag, konst, "strictEq");
  ctx.asm.jumpIfZero(flag, slowLabel);
  ctx.asm.movImm(konst, 0);
  ctx.asm.cmp(flag, index, konst, "lt");
  ctx.asm.jumpIfNonZero(flag, slowLabel);
  ctx.asm.loadHeapSize(flag, object);
  ctx.asm.cmp(flag, index, flag, "ge");
  ctx.asm.jumpIfNonZero(flag, slowLabel);
  ctx.asm.loadArrayElemDyn(ctx.asm.returnReg, object, index);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(slowLabel);
  ctx.asm.mov(ctx.asm.arg(1), index);
  ctx.asm.releaseTemp(index);
}

/**
 * What a place of the program that reads or writes a constant name remembers (`readAtSite`): the shape seen first and
 * the byte offset of the property in it. Null where the target has no such access, or where the key is computed.
 */
function reservePropertySite(ctx: EmitterContext, property: string | IRNode): { label: string; miss: string; done: string } | null {
  if (!ctx.asm.propertySites || process.env.NTSC_GETPROP_IC === "0") return null;
  if (typeof property !== "string" && property.kind !== "StringLiteral") return null;
  ctx.runtimePropertySiteUsed = true;
  const id = ctx.labelCounter++;
  const label = `.L_ntsc_site_${id}`;
  ctx.asm.addUnscannedData([`${label}:`, ctx.asm.dataSlotInt(PROPERTY_SITE_EMPTY), ctx.asm.dataSlotInt(0)].join("\n"));
  return { label, miss: `.L_rtcore_site_miss_${id}`, done: `.L_rtcore_site_done_${id}` };
}

/**
 * `entry` = the place of (shape, key) in the table of known names; `scratch` is lost. Every bit of the key counts: the text of short
 * names (`done`, `value`) is side by side, and two of one shape in the same place would put each other out at every read.
 */
function emitPropertyEntryAddress(ctx: EmitterContext, entry: string, shape: string, key: string, scratch: string): void {
  ctx.asm.ushrImm(entry, shape, 4);
  ctx.asm.xor(entry, entry, key);
  ctx.asm.andImm(entry, entry, GETPROP_IC_TABLE_SLOTS - 1);
  ctx.asm.shlImm(entry, entry, GETPROP_IC_ENTRY_SHIFT);
  ctx.asm.loadGlobalAddress(scratch, GETPROP_IC_TABLE_LABEL);
  ctx.asm.add(entry, entry, scratch);
}

/**
 * Answers a read or a write from the table of known names before any frame exists, in registers a call may destroy:
 * a component reads dozens of names its props do not have, and each one walked the shape with strcmp.
 *
 * `next` is the label of the code that does the whole work when the table has no answer; the probe then also teaches the caller's
 * site, the last argument, unless it already knows a shape (a place that sees many keeps the first, and the table
 * serves the rest). Without `next` the helper's own body follows the probe.
 */
function emitPropertyProbe(ctx: EmitterContext, access: "read" | "write", next: string | null): void {
  const id = ctx.labelCounter++;
  const L = (name: string): string => `.L_rtcore_property_${name}_${id}`;
  const object = ctx.asm.arg(0), key = ctx.asm.arg(1), value = ctx.asm.arg(2);
  const site = ctx.asm.arg(access === "read" ? 2 : 3);
  const shape = ctx.asm.arg(4), entry = ctx.asm.arg(5), at = ctx.asm.argRegCount > 6 ? ctx.asm.arg(6) : ctx.asm.returnReg;
  ctx.asm.andImm(at, object, 7);
  ctx.asm.jumpIfNonZero(at, L("unknown"));
  ctx.asm.jumpIfZero(object, L("unknown"));
  ctx.asm.loadHeapShape(shape, object);
  emitPropertyEntryAddress(ctx, entry, shape, key, at);
  ctx.asm.loadFromReg(at, entry, 0);
  ctx.asm.cmp(at, at, shape, "strictNe");
  ctx.asm.jumpIfNonZero(at, L("unknown"));
  ctx.asm.loadFromReg(at, entry, 8);
  ctx.asm.cmp(at, at, key, "strictNe");
  ctx.asm.jumpIfNonZero(at, L("unknown"));
  // The entry holds the key too: its register is free from here on, and "refused" loads it back.
  ctx.asm.loadFromReg(at, entry, 16);
  ctx.asm.movImm(key, 0);
  ctx.asm.cmp(key, at, key, "lt");
  ctx.asm.jumpIfNonZero(key, L(access === "read" ? "absent" : "refused"));
  ctx.asm.loadHeapSize(key, object);
  ctx.asm.cmp(key, at, key, "ge");
  ctx.asm.jumpIfNonZero(key, L("refused"));
  if (access === "write") {
    // A shape with optional fields also records which of them the object has.
    ctx.asm.loadFromReg(key, shape, 0);
    ctx.asm.shlImm(key, key, 4);
    ctx.asm.add(key, key, shape);
    ctx.asm.loadFromReg(key, key, ctx.asm.wordSize);
    ctx.asm.jumpIfNonZero(key, L("refused"));
  }
  ctx.asm.loadFromReg(key, object, 8);
  ctx.asm.add(at, at, key);
  ctx.asm.shlImm(at, at, 3);
  ctx.asm.addImm(at, at, 32);
  if (next !== null) {
    ctx.asm.loadFromReg(key, site, 0);
    ctx.asm.addImm(key, key, -PROPERTY_SITE_EMPTY);
    ctx.asm.jumpIfNonZero(key, L("taught"));
    // An object's own descriptor goes with the object, and a place only learns once: one that was learned says so, and
    // its address never comes back (features/objects/runtime/expando.ts). The entry has no more use here.
    ctx.asm.loadFromReg(key, shape, -2 * ctx.asm.wordSize);
    ctx.asm.movImm(entry, OWN_DESCRIPTOR_MAGIC);
    ctx.asm.cmp(key, key, entry, "strictNe");
    ctx.asm.jumpIfNonZero(key, L("teach"));
    ctx.asm.storeToReg(shape, -4 * ctx.asm.wordSize, entry);
    ctx.asm.emitLabel(L("teach"));
    ctx.asm.storeToReg(site, 8, at);
    ctx.asm.storeToReg(site, 0, shape);
    ctx.asm.emitLabel(L("taught"));
  }
  ctx.asm.add(at, at, object);
  if (access === "read") ctx.asm.loadFromReg(ctx.asm.returnReg, at, 0);
  else {
    ctx.asm.storeToReg(at, 0, value);
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
  }
  ctx.asm.ret();
  if (access === "read") {
    ctx.asm.emitLabel(L("absent"));
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.ret();
  }
  ctx.asm.emitLabel(L("refused"));
  ctx.asm.loadFromReg(key, entry, 8);
  ctx.asm.emitLabel(L("unknown"));
  if (next === null) return;
  ctx.asm.loadFromReg(at, site, 0);
  ctx.asm.addImm(at, at, -PROPERTY_SITE_EMPTY);
  ctx.asm.jumpIfNonZero(at, next);
  emitTeachingPropertyCall(ctx, access);
}

/**
 * The first access of a place, when the table has no answer: the whole work, and then what it wrote in the table goes to the place
 * at once. Waiting for the table to answer the second time never ends where two names of a hot path share a place in it: each one
 * puts the other out, and both walk the shape with strcmp at every access (50 accesses per request in a `native:http` server).
 * An object's own descriptor is left for the table to teach: most die with the object, and a place learns only once.
 */
function emitTeachingPropertyCall(ctx: EmitterContext, access: "read" | "write"): void {
  const id = ctx.labelCounter++;
  const done = `.L_rtcore_property_taught_done_${id}`;
  const object = ctx.asm.arg(0), key = ctx.asm.arg(1), site = ctx.asm.arg(2), test = ctx.asm.arg(3);
  const shape = ctx.asm.arg(4), entry = ctx.asm.arg(5), at = ctx.asm.returnReg;
  ctx.asm.enterFrame(32);
  ctx.asm.storeToReg(ctx.asm.frameReg, -8, object);
  ctx.asm.storeToReg(ctx.asm.frameReg, -16, key);
  ctx.asm.storeToReg(ctx.asm.frameReg, -24, ctx.asm.arg(access === "read" ? 2 : 3));
  ctx.asm.call(access === "read" ? RUNTIME_CORE_SYMBOLS.getProperty : RUNTIME_CORE_SYMBOLS.setProperty);
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, ctx.asm.returnReg);
  ctx.asm.loadFromReg(object, ctx.asm.frameReg, -8);
  ctx.asm.andImm(test, object, 7);
  ctx.asm.jumpIfNonZero(test, done);
  ctx.asm.jumpIfZero(object, done);
  ctx.asm.loadHeapShape(shape, object);
  ctx.asm.jumpIfZero(shape, done);
  ctx.asm.loadFromReg(key, ctx.asm.frameReg, -16);
  emitPropertyEntryAddress(ctx, entry, shape, key, test);
  ctx.asm.loadFromReg(test, entry, 0);
  ctx.asm.cmp(test, test, shape, "strictNe");
  ctx.asm.jumpIfNonZero(test, done);
  ctx.asm.loadFromReg(test, entry, 8);
  ctx.asm.cmp(test, test, key, "strictNe");
  ctx.asm.jumpIfNonZero(test, done);
  // -1 is an absent name; from the header's slot count on, a key added later lives outside the object.
  ctx.asm.loadFromReg(entry, entry, 16);
  ctx.asm.movImm(test, 0);
  ctx.asm.cmp(test, entry, test, "lt");
  ctx.asm.jumpIfNonZero(test, done);
  ctx.asm.loadHeapSize(test, object);
  ctx.asm.cmp(test, entry, test, "ge");
  ctx.asm.jumpIfNonZero(test, done);
  if (access === "write") {
    ctx.asm.loadFromReg(test, shape, 0);
    ctx.asm.shlImm(test, test, 4);
    ctx.asm.add(test, test, shape);
    ctx.asm.loadFromReg(test, test, ctx.asm.wordSize);
    ctx.asm.jumpIfNonZero(test, done);
  }
  ctx.asm.loadFromReg(test, shape, -2 * ctx.asm.wordSize);
  ctx.asm.movImm(key, OWN_DESCRIPTOR_MAGIC);
  ctx.asm.cmp(test, test, key, "strictEq");
  ctx.asm.jumpIfNonZero(test, done);
  // The byte offset of the slot, after the header and the words that say which optional fields the object has.
  ctx.asm.loadFromReg(test, object, 8);
  ctx.asm.add(entry, entry, test);
  ctx.asm.shlImm(entry, entry, 3);
  ctx.asm.addImm(entry, entry, 32);
  ctx.asm.loadFromReg(site, ctx.asm.frameReg, -24);
  ctx.asm.storeToReg(site, 8, entry);
  ctx.asm.storeToReg(site, 0, shape);
  ctx.asm.emitLabel(done);
  ctx.asm.loadFromReg(at, ctx.asm.frameReg, -32);
  ctx.asm.leaveFrame();
  ctx.asm.ret();
}

export function emitFallbackPropertyRead(
  ctx: EmitterContext,
  accessNode: IRNode | null,
  objectReg: string,
  objectNode: IRNode,
  property: string | IRNode,
  symtab: Symtab,
  options: PropertyKeyOptions = {},
): string {
  ctx.runtimeCapabilities.dynamic.heapCore = true;
  ctx.runtimeCapabilities.dynamic.propertyRead = true;
  const shouldUseIndexFallback = (() => {
    const staticNumericIndex = resolveNumericPropertyIndex(property);
    if (staticNumericIndex != null) {
      if (
        accessNode &&
        accessNode.kind === "MemberAccess" &&
        accessNode.computed === false
      ) {
        return false;
      }
      return true;
    }
    const inferredObjectType = ctx.inferVarType(objectNode);
    if (options.forceStringKey) {
      return false;
    }
    if (
      inferredObjectType !== "array" &&
      inferredObjectType !== "unknown" &&
      inferredObjectType !== "object"
    ) return false;
    if (
      !accessNode ||
      accessNode.kind !== "MemberAccess" ||
      accessNode.computed === false
    ) {
      return false;
    }
    if (typeof property === "string") return false;
    return ctx.inferVarType(property) !== "string";
  })();
  const out = ctx.asm.temp();
  const site = shouldUseIndexFallback ? null : reservePropertySite(ctx, property);
  if (site !== null) {
    ctx.asm.readAtSite(out, objectReg, site.label, site.miss);
    ctx.asm.jump(site.done);
    ctx.asm.emitLabel(site.miss);
  }
  // A property helper is an ABI call even when it is nested in an operand.
  // Preserve the caller's temp Values before materializing a computed key.
  const volatileTemps = ctx.asm.callerSavedTempRegs();
  for (const reg of volatileTemps) ctx.asm.push(reg);
  // x64 can hold a live Value in returnReg. Two words preserve call alignment.
  const keepsReturnReg = ctx.asm.returnRegHoldsValues;
  if (keepsReturnReg) ctx.asm.pushAligned(ctx.asm.returnReg);
  const finishCall = (): void => {
    const result = ctx.asm.allocVarReg();
    ctx.asm.mov(result, ctx.asm.returnReg);
    if (keepsReturnReg) ctx.asm.popAligned(ctx.asm.returnReg);
    for (let i = volatileTemps.length - 1; i >= 0; i--) ctx.asm.pop(volatileTemps[i]!);
    ctx.asm.mov(out, result);
    ctx.asm.releaseTemp(result);
  };
  // Preserve object across key/index materialization; temp allocation may alias objectReg.
  ctx.asm.push(objectReg);
  // A computed key whose type the emitter cannot infer (an element of a string[],
  // a parameter of a union type) is a string or an index only at run time, as in
  // JavaScript: dispatch on its kind. Scratch lives in argument registers (the
  // temp pool never hands them out), so no temp is requested here.
  if (isDynamicKey(ctx, property, options)) {
    const valueReg = options.keyValueReg ?? ctx.emitExpr(property as IRNode, symtab);
    const id = ctx.labelCounter++;
    const L = (name: string): string => `.L_rtcore_dynamic_key_${name}_${id}`;
    const scratch = ctx.asm.arg(1);
    const kind = ctx.asm.arg(2);
    ctx.asm.isIntValue(scratch, valueReg);
    ctx.asm.jumpIfNonZero(scratch, L("int"));
    ctx.asm.isRefValue(scratch, valueReg);
    ctx.asm.jumpIfZero(scratch, L("number"));
    ctx.asm.loadHeapKind(scratch, valueReg);
    ctx.asm.movImm(kind, HeapKind.String);
    ctx.asm.cmp(scratch, scratch, kind, "strictEq");
    ctx.asm.jumpIfZero(scratch, L("number"));
    ctx.asm.loadStringDataPtr(scratch, valueReg);
    ctx.asm.peekStack(ctx.asm.arg(0), 0);
    ctx.runtimePropertyFallbackCallEmitted = true;
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.getProperty);
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("int"));
    ctx.asm.unboxIntValue(scratch, valueReg);
    ctx.asm.jump(L("index"));
    ctx.asm.emitLabel(L("number"));
    ctx.runtimeNumberHelpersUsed = true;
    ctx.runtimeArrayIndexHelperUsed = true;
    ctx.asm.mov(ctx.asm.arg(0), valueReg);
    ctx.asm.call("ntsc_value_to_array_index");
    ctx.asm.mov(scratch, ctx.asm.returnReg);
    ctx.asm.emitLabel(L("index"));
    ctx.asm.peekStack(ctx.asm.arg(0), 0);
    ctx.runtimeCapabilities.dynamic.indexRead = true;
    emitInlineArrayIndexRead(ctx, scratch, L("done"));
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.getIndex);
    ctx.asm.emitLabel(L("done"));
    ctx.asm.dropPushed(1);
    finishCall();
    if (!options.keyValueReg) ctx.asm.releaseTemp(valueReg);
    return out;
  }
  if (shouldUseIndexFallback) {
    // A computed key is evaluated AFTER this point and can wrap the temp pool, which
    // then hands the key's value register to a temp taken here: `isIntValue(flag,
    // value)` and `cset` overwrote the key (`t[h + 1 + i * 2]` read `t[0]`). The
    // flag/index of a computed key therefore lives in argument register 1 (the pool
    // never hands it out; nothing between here and the getIndex call uses it).
    const literalIndex = resolveNumericPropertyIndex(property);
    const keyIsLiteral = literalIndex !== null || typeof property === "string";
    const indexReg = keyIsLiteral ? ctx.asm.temp() : ctx.asm.arg(1);
    if (keyIsLiteral) {
      ctx.asm.movImm(indexReg, literalIndex ?? -1);
    } else {
      // A key that is not a tagged integer may still be an index: `xs[-0]` and
      // `xs[2.0]` read elements 0 and 2, `xs[0.5]` reads no element.
      const valueReg = options.keyValueReg ?? ctx.emitExpr(property, symtab);
      const id = ctx.labelCounter++;
      const intLabel = `.L_rtcore_index_key_int_${id}`;
      const doneLabel = `.L_rtcore_index_key_done_${id}`;
      // indexReg doubles as the flag: one more temp here ran out the x86_64 pool,
      // which handed out a live register (ECDSA verify threw on x86_64 only).
      ctx.asm.isIntValue(indexReg, valueReg);
      ctx.asm.jumpIfNonZero(indexReg, intLabel);
      ctx.runtimeNumberHelpersUsed = true;
      ctx.runtimeArrayIndexHelperUsed = true;
      ctx.asm.mov(ctx.asm.arg(0), valueReg);
      ctx.asm.call("ntsc_value_to_array_index");
      ctx.asm.mov(indexReg, ctx.asm.returnReg);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(intLabel);
      ctx.asm.unboxIntValue(indexReg, valueReg);
      ctx.asm.emitLabel(doneLabel);
      if (!options.keyValueReg) ctx.asm.releaseTemp(valueReg);
    }
    ctx.asm.pop(ctx.asm.arg(0));
    // `o[0]` of a receiver whose type the emitter does not know (a template strings
    // object, `{ "0": x }`): getIndex only reads arrays, so a plain object reads the
    // property named by the literal index (known here, no conversion). Every other
    // kind (string, function, ...) keeps the getIndex result.
    const staticKey = literalIndex === null ? null : String(literalIndex);
    const doneLabel = `.L_rtcore_static_index_done_${ctx.labelCounter++}`;
    if (staticKey !== null && ctx.inferVarType(objectNode) !== "array") {
      const indexLabel = `${doneLabel}_index`;
      const scratch = ctx.asm.arg(2);
      ctx.asm.isRefValue(scratch, ctx.asm.arg(0));
      ctx.asm.jumpIfZero(scratch, indexLabel);
      ctx.asm.loadHeapKind(scratch, ctx.asm.arg(0));
      ctx.asm.movImm(ctx.asm.arg(1), HeapKind.Object);
      ctx.asm.cmp(scratch, scratch, ctx.asm.arg(1), "strictEq");
      ctx.asm.jumpIfZero(scratch, indexLabel);
      ctx.asm.loadGlobalAddress(ctx.asm.arg(1), ctx.asm.addData(staticKey));
      ctx.runtimePropertyFallbackCallEmitted = true;
      ctx.asm.call(RUNTIME_CORE_SYMBOLS.getProperty);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(indexLabel);
    }
    if (keyIsLiteral) ctx.asm.mov(ctx.asm.arg(1), indexReg);
    // The helper is emitted after the program: a read built during emission
    // (the for-of desugaring) has to request it here, not only in the pre-scan.
    ctx.runtimeCapabilities.dynamic.indexRead = true;
    emitInlineArrayIndexRead(ctx, indexReg, doneLabel);
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.getIndex);
    ctx.asm.emitLabel(doneLabel);
    finishCall();
    if (keyIsLiteral) ctx.asm.releaseTemp(indexReg);
    return out;
  }

  const keyReg = ctx.asm.temp();
  if (typeof property === "string") {
    const label = ctx.asm.addData(property);
    ctx.asm.loadGlobalAddress(keyReg, label);
  } else if (property.kind === "StringLiteral") {
    const label = ctx.asm.addData(property.value);
    ctx.asm.loadGlobalAddress(keyReg, label);
  } else {
    const valueReg = options.keyValueReg ?? ctx.emitExpr(property, symtab);
    if (options.forceStringKey || ctx.inferVarType(property) === "string") {
      ctx.asm.loadStringDataPtr(keyReg, valueReg);
    } else {
      ctx.asm.mov(keyReg, valueReg);
    }
    if (!options.keyValueReg) ctx.asm.releaseTemp(valueReg);
  }
  ctx.asm.pop(ctx.asm.arg(0));
  ctx.asm.mov(ctx.asm.arg(1), keyReg);
  ctx.runtimePropertyFallbackCallEmitted = true;
  if (site === null) ctx.asm.call(RUNTIME_CORE_SYMBOLS.getProperty);
  else {
    ctx.asm.loadGlobalAddress(ctx.asm.arg(2), site.label);
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.getPropertyAt);
  }
  finishCall();
  if (site !== null) ctx.asm.emitLabel(site.done);
  ctx.asm.releaseTemp(keyReg);
  return out;
}

function emitFallbackPropertyWrite(
  ctx: EmitterContext,
  objectReg: string,
  property: string | IRNode,
  symtab: Symtab,
  valueReg: string,
  options: PropertyKeyOptions = {},
): void {
  ctx.runtimeCapabilities.dynamic.heapCore = true;
  ctx.runtimeCapabilities.dynamic.propertyRead = true;
  const site = reservePropertySite(ctx, property);
  if (site !== null) {
    ctx.asm.writeAtSite(objectReg, valueReg, site.label, site.miss);
    ctx.asm.jump(site.done);
    ctx.asm.emitLabel(site.miss);
  }
  // Preserve object/value across key materialization; temp allocation may alias both.
  ctx.asm.push(objectReg);
  ctx.asm.push(valueReg);
  const keyReg = ctx.asm.temp();
  if (typeof property === "string") {
    const label = ctx.asm.addData(property);
    ctx.asm.loadGlobalAddress(keyReg, label);
  } else if (property.kind === "StringLiteral") {
    const label = ctx.asm.addData(property.value);
    ctx.asm.loadGlobalAddress(keyReg, label);
  } else {
    const value = options.keyValueReg ?? ctx.emitExpr(property, symtab);
    if (options.forceStringKey || ctx.inferVarType(property) === "string") {
      ctx.asm.loadStringDataPtr(keyReg, value);
    } else if (isDynamicKey(ctx, property, options)) {
      // Unknown key type: a string key passes its bytes, anything else the
      // Value (an integer is the no-op of the helper's guard), decided at run time.
      const id = ctx.labelCounter++;
      const done = `.L_rtcore_dynamic_set_key_done_${id}`;
      const scratch = ctx.asm.arg(1);
      const kind = ctx.asm.arg(2);
      ctx.asm.mov(keyReg, value);
      ctx.asm.isRefValue(scratch, value);
      ctx.asm.jumpIfZero(scratch, done);
      ctx.asm.loadHeapKind(scratch, value);
      ctx.asm.movImm(kind, HeapKind.String);
      ctx.asm.cmp(scratch, scratch, kind, "strictEq");
      ctx.asm.jumpIfZero(scratch, done);
      ctx.asm.loadStringDataPtr(keyReg, value);
      ctx.asm.emitLabel(done);
    } else {
      ctx.asm.mov(keyReg, value);
    }
    if (!options.keyValueReg) ctx.asm.releaseTemp(value);
  }
  ctx.asm.pop(ctx.asm.arg(2));
  ctx.asm.pop(ctx.asm.arg(0));
  ctx.asm.mov(ctx.asm.arg(1), keyReg);
  ctx.runtimePropertyFallbackCallEmitted = true;
  if (site === null) ctx.asm.call(RUNTIME_CORE_SYMBOLS.setProperty);
  else {
    ctx.asm.loadGlobalAddress(ctx.asm.arg(3), site.label);
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.setPropertyAt);
    ctx.asm.emitLabel(site.done);
  }
  ctx.asm.releaseTemp(keyReg);
}


/** Menos propriedades constantes que isto: gravar uma a uma sai mais curto que o `memcpy` do molde. */
const OBJECT_MOLD_MIN_CONSTANT_PROPERTIES = 4;

/**
 * Molde de um objeto literal: cabecalho, palavras de presenca (zero) e os campos constantes como dado
 * imutavel fora das raizes do GC; os dinamicos ficam 0 e o codigo os grava depois. O objeto vivo e uma
 * copia (`memcpy` do objeto inteiro), entao cada avaliacao continua alocando um objeto novo e mutavel.
 * Sem molde para campo opcional (a presenca e um bit gravado em tempo de execucao).
 */
function planObjectMold(
  ctx: EmitterContext,
  properties: ReadonlyArray<{ key: string; value: IRNode }>,
  typedLayout: IRObjectLiteral["typedLayout"],
  shapeLabel: string,
  totalBytes: number,
): { label: string; constant: boolean[] } | null {
  if (typedLayout?.fields.some((field) => field.optional)) return null;
  const words = properties.map((property) => constantElementWord(ctx, property.value));
  if (words.filter((word) => word !== null).length < OBJECT_MOLD_MIN_CONSTANT_PROPERTIES) return null;
  const slots: string[] = new Array<string>(totalBytes / 8);
  slots[0] = ctx.asm.dataSlotInt(HeapKind.Object);
  slots[1] = ctx.asm.dataSlotInt(typedLayout ? typedLayout.presenceWordCount : 0);
  slots[2] = ctx.asm.dataSlotPtr(shapeLabel);
  slots[3] = ctx.asm.dataSlotInt(typedLayout ? typedLayout.fieldCount : properties.length);
  for (let index = 4; index < slots.length; index++) slots[index] = ctx.asm.dataSlotInt(0);
  properties.forEach((property, index) => {
    const word = words[index];
    if (word === null || word === undefined) return;
    const field = typedLayout?.fields[index];
    const slot = typedLayout ? (field ? field.fieldOffset / 8 : -1) : 4 + index;
    if (slot < 4 || slot >= slots.length || !Number.isInteger(slot)) throw new Error(`[emit] molde de objeto: deslocamento invalido para "${property.key}"`);
    slots[slot] = word;
  });
  const label = `.L_ntsc_object_mold_${ctx.labelCounter++}`;
  ctx.asm.addConstData([ctx.asm.dataSlotAlign(), `${label}:`, ...slots].join("\n"));
  return { label, constant: words.map((word) => word !== null) };
}

export function emitObjectAlloc(
  ctx: EmitterContext,
  literal: IRObjectLiteral,
  symtab: Symtab,
): string {
  const typedLayout = literal.typedLayout;
  const descriptor = ensureShapeDescriptorEmitted(
    ctx,
    createRuntimeShapeDescriptor(
      typedLayout
        ? typedLayout.fields.map((field) => field.key)
        : literal.properties.map((property) => property.key),
      typedLayout?.fields.map((field) =>
        field.optional && typeof field.presenceWordOffset === "number" && typeof field.presenceBit === "number"
          ? { wordOffset: field.presenceWordOffset, bit: field.presenceBit }
          : null,
      ),
    ),
  );

  const properties = typedLayout
    ? typedLayout.fields.map((field, index) => ({
        key: field.key,
        value: literal.properties[index]?.value ?? ({ kind: "UndefinedLiteral" } as const),
      }))
    : literal.properties;

  // O objeto em construcao vive num SLOT DO FRAME entre os campos, nao num var
  // reg: a avaliacao de cada valor aloca var regs e, com 3 fisicos (armv7), o
  // spill reentrega o registrador do objeto; o `pop(reg)` antigo o recuperava,
  // mas um spill feito enquanto o registrador segurava um VALOR era restaurado
  // por cima do objeto mais tarde (literal de 20 campos do sidecar reativo no
  // P2 lia `patchable` como [unknown]). Para cada campo: avalia o valor, recarrega
  // o objeto num temp, grava, solta. Var regs so no retorno.
  const reg = ctx.asm.allocVarReg();
  const payloadBytes = typedLayout
    ? typedLayout.presenceWordCount * 8 + typedLayout.fieldCount * 8
    : properties.length * 8;
  ctx.asm.allocHeap(reg, payloadBytes);
  const mold = planObjectMold(ctx, properties, typedLayout, descriptor.label, 32 + payloadBytes);
  if (mold !== null) {
    // memcpy do objeto inteiro (cabecalho + presenca + campos constantes); `reg` sobrevive pela pilha.
    ctx.asm.push(reg);
    ctx.asm.loadGlobalAddress(ctx.asm.arg(1), mold.label);
    ctx.asm.movImm(ctx.asm.arg(2), 32 + payloadBytes);
    ctx.asm.mov(ctx.asm.arg(0), reg);
    ctx.asm.call("memcpy");
    ctx.asm.pop(reg);
    if (mold.constant.every((isConstant) => isConstant)) return reg;
  } else {
    ctx.asm.initHeapHeader(
      reg,
      HeapKind.Object,
      typedLayout ? typedLayout.presenceWordCount : 0,
      descriptor.label,
      typedLayout ? typedLayout.fieldCount : properties.length,
    );

    if (typedLayout) {
      for (let word = 0; word < typedLayout.presenceWordCount; word++) {
        const zero = ctx.asm.temp();
        ctx.asm.movImm(zero, 0);
        ctx.asm.storeFieldSlot(reg, 32 + word * 8, zero);
        ctx.asm.releaseTemp(zero);
      }
    }
  }
  if (properties.length === 0) return reg;

  const objSlot = allocFrameSlot(ctx);
  storeSlot(ctx, objSlot, reg);
  ctx.asm.releaseTemp(reg);

  for (const index of writtenOrder(literal)) {
    const property = properties[index];
    if (property === undefined || mold?.constant[index]) continue;
    const valueReg = ctx.emitExpr(property.value, symtab);
    // O temp do objeto NAO pode ser o registrador do valor: com o pool cheio o
    // round-robin reentrega exatamente `valueReg` (o campo virava o proprio
    // objeto — `[object Object]` em todo glifo do atlas). Um segundo temp() apos
    // a exaustao e sempre outro registrador; o primeiro e solto no fim.
    let obj = ctx.asm.temp();
    let objExtra: string | null = null;
    if (obj === valueReg) {
      objExtra = obj;
      obj = ctx.asm.temp();
    }
    loadSlot(ctx, obj, objSlot);
    if (typedLayout) {
      const field = typedLayout.fields[index];
      if (field) {
        ctx.asm.storeFieldSlot(obj, field.fieldOffset, valueReg);
        if (field.optional && field.present && typeof field.presenceWordOffset === "number" && typeof field.presenceBit === "number") {
          ctx.asm.setPresenceBit(obj, field.presenceWordOffset, field.presenceBit);
        }
      }
    } else {
      ctx.asm.storeHeapSlot(obj, index, valueReg);
    }
    ctx.asm.releaseTemp(obj);
    if (objExtra !== null) ctx.asm.releaseTemp(objExtra);
    ctx.asm.releaseTemp(valueReg);
  }
  const out = ctx.asm.allocVarReg();
  loadSlot(ctx, out, objSlot);
  return out;
}

/** An object of these keys, still without their values: the caller fills every slot before anything else can allocate. */
export function emitUnfilledObject(ctx: EmitterContext, keys: readonly string[]): string {
  const descriptor = ensureShapeDescriptorEmitted(ctx, createRuntimeShapeDescriptor([...keys]));
  const reg = ctx.asm.allocVarReg();
  ctx.asm.allocHeap(reg, keys.length * 8);
  ctx.asm.initHeapHeader(reg, HeapKind.Object, 0, descriptor.label, keys.length);
  return reg;
}

/** An object of these keys with every one of them undefined. */
export function emitUndefinedObject(ctx: EmitterContext, keys: readonly string[]): string {
  const reg = emitUnfilledObject(ctx, keys);
  const empty = ctx.asm.temp();
  ctx.asm.emitUndefinedValue(empty);
  for (let index = 0; index < keys.length; index++) ctx.asm.storeHeapSlot(reg, index, empty);
  ctx.asm.releaseTemp(empty);
  return reg;
}

export function emitObjectAllocFromRegs(
  ctx: EmitterContext,
  properties: Array<{ key: string; valueReg: string }>,
): string {
  const descriptor = ensureShapeDescriptorEmitted(
    ctx,
    createRuntimeShapeDescriptor(properties.map((property) => property.key)),
  );
  for (const property of properties) {
    ctx.asm.push(property.valueReg);
  }
  const reg = ctx.asm.allocVarReg();
  ctx.asm.allocHeap(reg, properties.length * 8);
  ctx.asm.initHeapHeader(reg, HeapKind.Object, 0, descriptor.label, properties.length);
  for (let i = properties.length - 1; i >= 0; i--) {
    const valueReg = ctx.asm.temp();
    ctx.asm.pop(valueReg);
    ctx.asm.storeHeapSlot(reg, i, valueReg);
    ctx.asm.releaseTemp(valueReg);
  }
  return reg;
}

export function emitBoundClosureValue(
  ctx: EmitterContext,
  closureReg: string,
  environmentReg: string,
): string {
  ctx.asm.push(closureReg);
  ctx.asm.push(environmentReg);
  const reg = ctx.asm.allocVarReg();
  ctx.asm.allocHeap(reg, 16);
  const stableEnvironment = ctx.asm.temp();
  ctx.asm.pop(stableEnvironment);
  const stableClosure = ctx.asm.temp();
  ctx.asm.pop(stableClosure);
  const codeAddr = ctx.asm.temp();
  ctx.asm.loadHeapSlot(codeAddr, stableClosure, 0);
  ctx.asm.initHeapHeader(reg, HeapKind.Function, 0, null, FUNCTION_SLOTS);
  ctx.asm.storeHeapSlot(reg, 0, codeAddr);
  ctx.asm.storeHeapSlot(reg, 1, stableEnvironment);
  ctx.asm.releaseTemp(codeAddr);
  ctx.asm.releaseTemp(stableClosure);
  ctx.asm.releaseTemp(stableEnvironment);
  return reg;
}


/** Menos elementos constantes que isto: guardar um a um sai mais curto que o `memcpy` do molde. */
const ARRAY_MOLD_MIN_CONSTANT_ELEMENTS = 6;

/**
 * O elemento como PALAVRA DE DADO pronta (o mesmo Value que `emitExpr` montaria em registrador), ou `null`
 * quando ele depende de execucao. So literal: inteiro taggeado, fracionario/grande (objeto `Number` estatico),
 * string (objeto `String` estatico), booleano, null, undefined.
 */
function constantElementWord(ctx: EmitterContext, node: IRNode): string | null {
  if (ctx.rawLaneActive) return null;
  switch (node.kind) {
    case "Literal": {
      const value = node.value;
      if (!Number.isFinite(value) || Object.is(value, -0)) return null;
      if (Number.isInteger(value)) {
        const limit = 2 ** (ctx.asm.wordSize * 8 - 4);
        if (value < limit && value >= -limit && Math.abs(value) < 2 ** 49) return ctx.asm.dataSlotInt(boxIntImmediate(value));
      }
      return ctx.asm.dataSlotPtr(staticNumberLabel(ctx, value));
    }
    case "StringLiteral":
      return ctx.asm.dataSlotPtr(getOrCreateStaticStringObject(ctx, node.value).objectLabel);
    case "BooleanLiteral":
      return ctx.asm.dataSlotInt(node.value ? VALUE_TRUE : VALUE_FALSE);
    case "NullLiteral":
      return ctx.asm.dataSlotInt(VALUE_NULL);
    case "UndefinedLiteral":
      return ctx.asm.dataSlotInt(VALUE_UNDEFINED);
    default:
      return null;
  }
}

/**
 * Molde de um array literal: os elementos constantes como dado imutavel fora das raizes do GC (os
 * dinamicos ficam 0 e o codigo os grava depois). O buffer vivo e uma copia (`memcpy`): cada avaliacao do
 * literal continua produzindo um array novo e mutavel, identico ao que os stores um a um produziam.
 */
function planArrayMold(ctx: EmitterContext, literal: IRArrayLiteral): { label: string; constant: boolean[] } | null {
  const words = literal.elements.map((element) => constantElementWord(ctx, element));
  if (words.filter((word) => word !== null).length < ARRAY_MOLD_MIN_CONSTANT_ELEMENTS) return null;
  const label = `.L_ntsc_array_mold_${ctx.labelCounter++}`;
  ctx.asm.addConstData([ctx.asm.dataSlotAlign(), `${label}:`, ...words.map((word) => word ?? ctx.asm.dataSlotInt(0))].join("\n"));
  return { label, constant: words.map((word) => word !== null) };
}

export function emitArrayAlloc(
  ctx: EmitterContext,
  literal: IRArrayLiteral,
  symtab: Symtab,
): string {
  const reg = ctx.asm.allocVarReg();
  const initialLen = literal.elements.length;
  // Exactly what it holds: few literals grow, and a slot nobody filled would keep an old address of that memory.
  const initialCap = initialLen;

  // Header: 16-byte payload (slot0 = capacity, slot1 = dataPtr).
  // The actual element data lives in a separately malloc'd buffer.
  ctx.asm.allocHeap(reg, 16);
  ctx.asm.initHeapHeader(reg, HeapKind.Array, 0, null, initialLen);
  const mold = planArrayMold(ctx, literal);

  if (initialLen === 0) {
    // `[]` has no backing store: capacity 0 and a null dataPtr. Every writer
    // grows through its capacity check (push, indexed write past the end,
    // splice, length=) and every reader is bounded by size == 0; the GC
    // already skips a null dataPtr. Saves one allocation per empty literal.
    const zeroReg = ctx.asm.temp();
    ctx.asm.movImm(zeroReg, 0);
    ctx.asm.storeArrayCapacity(reg, zeroReg);
    ctx.asm.storeArrayDataPtr(reg, zeroReg);
    ctx.asm.releaseTemp(zeroReg);
  } else {
    // Allocate the element data buffer (raw, no heap header).
    ctx.asm.push(reg);
    const dataBufReg = ctx.asm.temp();
    ctx.asm.allocRaw(dataBufReg, initialCap * 8);
    if (mold !== null) {
      // memcpy devolve o destino; os temporarios nao sobrevivem a chamada, o registrador de retorno sim.
      ctx.asm.loadGlobalAddress(ctx.asm.arg(1), mold.label);
      ctx.asm.movImm(ctx.asm.arg(2), initialLen * 8);
      ctx.asm.mov(ctx.asm.arg(0), dataBufReg);
      ctx.asm.call("memcpy");
      ctx.asm.mov(dataBufReg, ctx.asm.returnReg);
    }
    ctx.asm.pop(reg);

    // Store capacity (untagged) and dataPtr into the header slots.
    const capReg = ctx.asm.temp();
    ctx.asm.movImm(capReg, initialCap);
    ctx.asm.storeArrayCapacity(reg, capReg);
    ctx.asm.releaseTemp(capReg);
    ctx.asm.storeArrayDataPtr(reg, dataBufReg);
    ctx.asm.releaseTemp(dataBufReg);
  }

  // Nested element construction can spill/reuse var registers. Keep the array
  // in its own frame slot, just as object construction preserves its receiver.
  const arraySlot = allocFrameSlot(ctx);
  storeSlot(ctx, arraySlot, reg);
  ctx.asm.releaseTemp(reg);
  literal.elements.forEach((element, index) => {
    if (mold?.constant[index]) return;
    const valueReg = ctx.emitExpr(element, symtab);
    let arrayReg = ctx.asm.temp();
    let extra: string | null = null;
    if (arrayReg === valueReg) {
      extra = arrayReg;
      arrayReg = ctx.asm.temp();
    }
    loadSlot(ctx, arrayReg, arraySlot);
    ctx.asm.storeArrayElem(arrayReg, index, valueReg);
    ctx.asm.releaseTemp(arrayReg);
    if (extra !== null) ctx.asm.releaseTemp(extra);
    ctx.asm.releaseTemp(valueReg);
  });
  const out = ctx.asm.allocVarReg();
  loadSlot(ctx, out, arraySlot);
  return out;
}

export function emitNativeArrayPush(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const callId = ctx.ifLabelCounter++;
  const L = (suffix: string) => `.L_arr_push_${callId}_${suffix}`;
  // O array espera a avaliacao do VALOR num slot do frame, nao num var reg: o
  // valor (ex.: literal de objeto) aloca var regs e, com 3 fisicos (armv7), o
  // spill reentregava o registrador do array enquanto o `pop(arr2)` ainda ia
  // escreve-lo — o push gravava o proprio array como elemento (lines.push no
  // layout de texto do P2). Var regs so entram DEPOIS do valor, em ordem LIFO.
  const arrTmp = ctx.emitExpr(args[0]!, symtab);
  const arrSlot = allocFrameSlot(ctx);
  storeSlot(ctx, arrSlot, arrTmp);
  ctx.asm.releaseTemp(arrTmp);
  // O valor vai num VAR REG (callee-saved, fora do pool) imediatamente: o caminho
  // de grow pede temps (shift, cap, hasRoom) e num pool de 4 (armv7) o registrador
  // do valor era reentregue — `movImm(shiftReg, 3)` gravava 3 no lugar do elemento
  // (`nums.push(i*10)` no 5o push lia [unknown] no P2). No arm64 passava por folga.
  const valTmp = ctx.emitExpr(args[1]!, symtab);
  const valReg = ctx.asm.allocVarReg();
  ctx.asm.mov(valReg, valTmp);
  ctx.asm.releaseTemp(valTmp);
  const arr2 = ctx.asm.allocVarReg();
  loadSlot(ctx, arr2, arrSlot);
  // Load size and capacity (both raw untagged ints)
  const sizeReg = ctx.asm.temp();
  const capReg = ctx.asm.temp();
  emitListIsThere(ctx, arr2, sizeReg);
  ctx.asm.loadHeapSize(sizeReg, arr2);
  ctx.asm.loadArrayCapacity(capReg, arr2);
  // hasRoom = (size < capacity)
  const hasRoom = ctx.asm.temp();
  ctx.asm.cmp(hasRoom, sizeReg, capReg, "lt");
  ctx.asm.jumpIfNonZero(hasRoom, L("fast"));
  // --- Slow path: grow ---
  // The new number of elements outlives the call on the stack: only the list and the value sit in registers a call keeps.
  ctx.runtimeArrayGrowUsed = true;
  ctx.asm.push(sizeReg);
  ctx.asm.push(sizeReg);
  ctx.asm.addImm(ctx.asm.arg(1), sizeReg, 1);
  ctx.asm.mov(ctx.asm.arg(0), arr2);
  ctx.asm.call(RUNTIME_CORE_SYMBOLS.arrayGrow);
  ctx.asm.pop(sizeReg);
  ctx.asm.pop(sizeReg);
  // --- Fast path merge point ---
  ctx.asm.emitLabel(L("fast"));
  ctx.asm.releaseTemp(hasRoom);
  ctx.asm.releaseTemp(capReg);
  // Store element: arr[size] = val
  ctx.asm.storeArrayElemDyn(arr2, sizeReg, valReg);
  // newSize = size + 1
  const newSizeReg = ctx.asm.temp();
  ctx.asm.addImm(newSizeReg, sizeReg, 1);
  ctx.asm.releaseTemp(sizeReg);
  // Store new size at byte offset 24
  ctx.asm.storeFieldSlot(arr2, 24, newSizeReg);
  ctx.asm.releaseTemp(arr2);
  ctx.asm.releaseTemp(valReg);
  // Return boxed new length
  const out = ctx.asm.allocVarReg();
  ctx.asm.mov(out, newSizeReg);
  ctx.asm.boxIntValue(out, out);
  ctx.asm.releaseTemp(newSizeReg);
  return out;
}

/**
 * True when evaluating `node` can run a TS function. That call does not save the
 * pool temps the caller holds (only runtime helper calls do), so a value computed
 * before it has to wait on the stack. Conservative: only identifiers, literals and
 * operators over them are call-free.
 */
function mayRunUserCode(node: IRNode): boolean {
  switch (node.kind) {
    case "Identifier":
    case "Literal":
    case "StringLiteral":
    case "BooleanLiteral":
    case "NullLiteral":
    case "UndefinedLiteral":
      return false;
    case "Binary":
      return mayRunUserCode(node.left) || mayRunUserCode(node.right);
    default:
      return true;
  }
}

/**
 * Emits the operands of an intrinsic in order, all live together on return (one
 * register per operand, in operand order). An operand followed by one that may call
 * a TS function waits on the stack instead of in a pool temp: `sub(0, f(x))` and
 * `__ntsc_array_at_native(a, f(i))` read the first operand from a register `f` had
 * reused. Restored operands avoid every register that is already live, because a
 * nested operand can wrap the temp pool.
 */
export function operandReg(regs: readonly string[], index: number): string {
  const reg = regs[index];
  if (reg === undefined) throw new Error(`[emit] intrinsic operand ${index} is missing`);
  return reg;
}

export function emitOperandsAcrossCalls(
  ctx: EmitterContext,
  operands: readonly IRNode[],
  symtab: Symtab,
): string[] {
  const regs: (string | null)[] = [];
  for (let i = 0; i < operands.length; i++) {
    const reg = ctx.emitExpr(operands[i]!, symtab);
    if (operands.slice(i + 1).some(mayRunUserCode)) {
      ctx.asm.push(reg);
      ctx.asm.releaseTemp(reg);
      regs.push(null);
    } else {
      regs.push(reg);
    }
  }
  const live = regs.flatMap((reg) => (reg === null ? [] : [reg]));
  for (let i = regs.length - 1; i >= 0; i--) {
    if (regs[i] !== null) continue;
    const skipped: string[] = [];
    let restored = ctx.asm.temp();
    while (live.includes(restored)) {
      skipped.push(restored);
      restored = ctx.asm.temp();
    }
    for (let k = skipped.length - 1; k >= 0; k--) ctx.asm.releaseTemp(skipped[k]!);
    ctx.asm.pop(restored);
    regs[i] = restored;
    live.push(restored);
  }
  return regs.flatMap((reg) => (reg === null ? [] : [reg]));
}

/**
 * `__ntsc_array_at_native(array, index)`: the element read inline, as the
 * runtimes need it without the ntsc_get_index helper (native:set keeps its
 * canonical codegen, KNOWN_ISSUES §224). The array is trusted; an index that is
 * not a tagged integer or lies outside [0, size) reads undefined.
 */
export function emitNativeArrayAt(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const callId = ctx.ifLabelCounter++;
  const done = `.L_arr_at_${callId}_done`;
  const operands = emitOperandsAcrossCalls(ctx, args.slice(0, 2), symtab);
  const arrReg = operandReg(operands, 0);
  const indexReg = operandReg(operands, 1);
  const out = ctx.asm.allocVarReg();
  ctx.asm.emitUndefinedValue(out);
  // Flag and bound in argument registers (no call happens here): two more pool
  // temps would run out x86_64's four and hand back a live register.
  const flag = ctx.asm.arg(2);
  const bound = ctx.asm.arg(3);
  ctx.asm.isIntValue(flag, indexReg);
  ctx.asm.jumpIfZero(flag, done);
  ctx.asm.unboxIntValue(indexReg, indexReg);
  ctx.asm.movImm(bound, 0);
  ctx.asm.cmp(flag, indexReg, bound, "lt");
  ctx.asm.jumpIfNonZero(flag, done);
  ctx.asm.loadHeapSize(bound, arrReg);
  ctx.asm.cmp(flag, indexReg, bound, "ge");
  ctx.asm.jumpIfNonZero(flag, done);
  ctx.asm.loadArrayElemDyn(out, arrReg, indexReg);
  ctx.asm.emitLabel(done);
  ctx.asm.releaseTemp(indexReg);
  ctx.asm.releaseTemp(arrReg);
  return out;
}

/** `__ntsc_array_set_native(array, index, value)`: the store inline when the index is a tagged integer in [0, size); the result is undefined. */
export function emitNativeArraySet(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const callId = ctx.ifLabelCounter++;
  const done = `.L_arr_set_${callId}_done`;
  const operands = emitOperandsAcrossCalls(ctx, args.slice(0, 3), symtab);
  const arrReg = operandReg(operands, 0);
  const indexReg = operandReg(operands, 1);
  const valueReg = operandReg(operands, 2);
  // As in emitNativeArrayAt: the scratch is in argument registers.
  const flag = ctx.asm.arg(2);
  const bound = ctx.asm.arg(3);
  ctx.asm.isIntValue(flag, indexReg);
  ctx.asm.jumpIfZero(flag, done);
  ctx.asm.unboxIntValue(indexReg, indexReg);
  ctx.asm.movImm(bound, 0);
  ctx.asm.cmp(flag, indexReg, bound, "lt");
  ctx.asm.jumpIfNonZero(flag, done);
  ctx.asm.loadHeapSize(bound, arrReg);
  ctx.asm.cmp(flag, indexReg, bound, "ge");
  ctx.asm.jumpIfNonZero(flag, done);
  ctx.asm.storeArrayElemDyn(arrReg, indexReg, valueReg);
  ctx.asm.emitLabel(done);
  ctx.asm.releaseTemp(valueReg);
  ctx.asm.releaseTemp(indexReg);
  ctx.asm.releaseTemp(arrReg);
  const out = ctx.asm.allocVarReg();
  ctx.asm.emitUndefinedValue(out);
  return out;
}

export function emitNativeArrayPop(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const callId = ctx.ifLabelCounter++;
  const L = (suffix: string) => `.L_arr_pop_${callId}_${suffix}`;
  const arrReg = ctx.emitExpr(args[0]!, symtab);
  const sizeReg = ctx.asm.temp();
  emitListIsThere(ctx, arrReg, sizeReg);
  ctx.asm.loadHeapSize(sizeReg, arrReg);
  // hasElem = (size > 0). hasElem e alocado ANTES de zeroReg: o pool so devolve
  // o topo (LIFO) — com zeroReg alocado por ultimo, sua release e real e o temp
  // de newSize abaixo nao cai no recycle silencioso (no armv7, pool de 4, isso
  // entregava arrReg de novo e o pop lia o array a partir de `size-1`).
  const hasElem = ctx.asm.temp();
  const zeroReg = ctx.asm.temp();
  ctx.asm.movImm(zeroReg, 0);
  ctx.asm.cmp(hasElem, sizeReg, zeroReg, "gt");
  ctx.asm.releaseTemp(zeroReg);
  const out = ctx.asm.allocVarReg();
  ctx.asm.jumpIfNonZero(hasElem, L("has_elem"));
  // --- empty path ---
  ctx.asm.emitUndefinedValue(out);
  ctx.asm.jump(L("done"));
  // --- has_elem path ---
  ctx.asm.emitLabel(L("has_elem"));
  // newSize = size - 1
  const newSizeReg = ctx.asm.temp();
  ctx.asm.addImm(newSizeReg, sizeReg, -1);
  // Load last element via dynamic index access
  ctx.asm.loadArrayElemDyn(out, arrReg, newSizeReg);
  // Store new size
  ctx.asm.storeFieldSlot(arrReg, 24, newSizeReg);
  ctx.asm.releaseTemp(newSizeReg);
  ctx.asm.emitLabel(L("done"));
  ctx.asm.releaseTemp(hasElem);
  ctx.asm.releaseTemp(sizeReg);
  ctx.asm.releaseTemp(arrReg);
  return out;
}

/** Copy dense Values in the requested direction; no calls or allocation in the loop. */
function emitSpliceCopy(ctx: EmitterContext, source: string, target: string, sourceStart: string, targetStart: string, count: string, backward: boolean, label: string): void {
  const from = ctx.asm.allocVarReg();
  const to = ctx.asm.allocVarReg();
  const remaining = ctx.asm.allocVarReg();
  const offset = ctx.asm.temp();
  loadSlot(ctx, from, source);
  ctx.asm.loadArrayDataPtr(from, from);
  loadSlot(ctx, to, target);
  ctx.asm.loadArrayDataPtr(to, to);
  loadSlot(ctx, remaining, count);
  loadSlot(ctx, offset, sourceStart);
  if (backward) {
    ctx.asm.add(offset, offset, remaining);
    ctx.asm.addImm(offset, offset, -1);
  }
  ctx.asm.shlImm(offset, offset, 3);
  ctx.asm.add(from, from, offset);
  loadSlot(ctx, offset, targetStart);
  if (backward) {
    ctx.asm.add(offset, offset, remaining);
    ctx.asm.addImm(offset, offset, -1);
  }
  ctx.asm.shlImm(offset, offset, 3);
  ctx.asm.add(to, to, offset);
  ctx.asm.releaseTemp(offset);
  // No call in the loop: a pool temp (the three var regs of ARMv7 are taken).
  const value = ctx.asm.temp();
  ctx.asm.jumpIfNonZero(remaining, label + "_loop");
  ctx.asm.jump(label + "_done");
  ctx.asm.emitLabel(label + "_loop");
  ctx.asm.loadFromReg(value, from, 0);
  ctx.asm.storeToReg(to, 0, value);
  ctx.asm.addImm(from, from, backward ? -8 : 8);
  ctx.asm.addImm(to, to, backward ? -8 : 8);
  ctx.asm.addImm(remaining, remaining, -1);
  ctx.asm.jumpIfNonZero(remaining, label + "_loop");
  ctx.asm.emitLabel(label + "_done");
  ctx.asm.releaseTemp(value);
  ctx.asm.releaseTemp(remaining);
  ctx.asm.releaseTemp(to);
  ctx.asm.releaseTemp(from);
}

/** Dense Array.splice; stages all operands before reading length or mutating aliases. */
export function emitNativeArraySplice(ctx: EmitterContext, args: readonly IRNode[], symtab: Symtab): string {
  if (args.length === 0)
    throw new Error("[emitter] array splice requires a receiver");
  const callId = ctx.ifLabelCounter++;
  const L = (suffix: string) => `.L_arr_splice_${callId}_${suffix}`;
  const operands = args.map((arg) => {
    const slot = allocFrameSlot(ctx);
    const value = ctx.emitExpr(arg, symtab);
    storeSlot(ctx, slot, value);
    ctx.asm.releaseTemp(value);
    return slot;
  });
  // Keep the frame planner's eight extra scratch words synchronized with these nine slots.
  const length = allocFrameSlot(ctx);
  const start = allocFrameSlot(ctx);
  const removedCount = allocFrameSlot(ctx);
  const newLength = allocFrameSlot(ctx);
  const result = allocFrameSlot(ctx);
  const sourceStart = allocFrameSlot(ctx);
  const targetStart = allocFrameSlot(ctx);
  const copyCount = allocFrameSlot(ctx);
  const data = allocFrameSlot(ctx);
  const receiver = operands[0]!;
  const insertCount = Math.max(0, args.length - 3);
  const callNumber = (symbol: string, valueSlot: string, boundSlot?: string, negativeBound: boolean = false): string => {
    ctx.runtimeNumberHelpersUsed = true;
    const saved = ctx.asm.callerSavedTempRegs();
    for (const reg of saved)
      ctx.asm.push(reg);
    loadSlot(ctx, ctx.asm.arg(0), valueSlot);
    if (boundSlot !== undefined) {
      loadSlot(ctx, ctx.asm.arg(1), boundSlot);
      if (negativeBound) {
        const zero = ctx.asm.allocVarReg();
        ctx.asm.movImm(zero, 0);
        ctx.asm.sub(ctx.asm.arg(1), zero, ctx.asm.arg(1));
        ctx.asm.releaseTemp(zero);
      }
      ctx.asm.boxIntValue(ctx.asm.arg(1), ctx.asm.arg(1));
    }
    else if (symbol.endsWith("_lt_runtime")) {
      ctx.asm.movImm(ctx.asm.arg(1), 0);
      ctx.asm.boxIntValue(ctx.asm.arg(1), ctx.asm.arg(1));
    }
    ctx.asm.call(symbol);
    for (let i = saved.length - 1; i >= 0; i--)
      ctx.asm.pop(saved[i]!);
    const out = ctx.asm.allocVarReg();
    ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  };
  const numberBranch = (symbol: string, valueSlot: string, target: string, boundSlot?: string, negativeBound: boolean = false): void => {
    const value = callNumber(symbol, valueSlot, boundSlot, negativeBound);
    const flag = emitTruthyFlag(ctx, { kind: "Identifier", name: "__array_splice_comparison" }, symtab, value);
    ctx.asm.jumpIfNonZero(flag, target);
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(value);
  };
  const normalize = (valueSlot: string, bound: string, output: string, relative: boolean, prefix: string): void => {
    const value = ctx.asm.allocVarReg();
    const flag = ctx.asm.allocVarReg();
    loadSlot(ctx, value, valueSlot);
    ctx.asm.isIntValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, L(prefix + "_integer"));
    ctx.asm.isNaNValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, L(prefix + "_zero"));
    const nullish = emitNullishFlag(ctx, { kind: "Identifier", name: "__array_splice_index" }, symtab, value, { skipStaticInference: true });
    ctx.asm.jumpIfNonZero(nullish, L(prefix + "_zero"));
    ctx.asm.releaseTemp(nullish);
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(value);
    numberBranch("ntsc_number_ge_runtime", valueSlot, L(prefix + "_upper"), bound);
    numberBranch("ntsc_number_le_runtime", valueSlot, L(prefix + "_zero"), bound, true);
    numberBranch("ntsc_number_lt_runtime", valueSlot, L(prefix + "_negative"));
    const floor = callNumber("ntsc_math_floor_runtime", valueSlot);
    storeSlot(ctx, output, floor);
    ctx.asm.releaseTemp(floor);
    ctx.asm.jump(L(prefix + "_normalize"));
    ctx.asm.emitLabel(L(prefix + "_negative"));
    const ceil = callNumber("ntsc_math_ceil_runtime", valueSlot);
    storeSlot(ctx, output, ceil);
    ctx.asm.releaseTemp(ceil);
    ctx.asm.emitLabel(L(prefix + "_normalize"));
    const normalized = callNumber("ntsc_number_normalize_int_runtime", output);
    ctx.asm.unboxIntValue(normalized, normalized);
    storeSlot(ctx, output, normalized);
    ctx.asm.releaseTemp(normalized);
    ctx.asm.jump(L(prefix + "_clamp"));
    ctx.asm.emitLabel(L(prefix + "_integer"));
    const raw = ctx.asm.allocVarReg();
    loadSlot(ctx, raw, valueSlot);
    ctx.asm.unboxIntValue(raw, raw);
    storeSlot(ctx, output, raw);
    ctx.asm.releaseTemp(raw);
    ctx.asm.emitLabel(L(prefix + "_clamp"));
    // Three var regs at most (ARMv7 has three, and a fourth spills the first
    // while both are in use): `test` doubles as the zero operand, since cmp
    // reads its operands before writing.
    const index = ctx.asm.allocVarReg();
    const limit = ctx.asm.allocVarReg();
    const test = ctx.asm.allocVarReg();
    loadSlot(ctx, index, output);
    loadSlot(ctx, limit, bound);
    ctx.asm.movImm(test, 0);
    ctx.asm.cmp(test, index, test, "ge");
    ctx.asm.jumpIfNonZero(test, L(prefix + "_positive"));
    if (relative)
      ctx.asm.add(index, index, limit);
    ctx.asm.movImm(test, 0);
    ctx.asm.cmp(test, index, test, "lt");
    ctx.asm.jumpIfNonZero(test, L(prefix + "_zero"));
    ctx.asm.emitLabel(L(prefix + "_positive"));
    ctx.asm.cmp(test, index, limit, "ge");
    ctx.asm.jumpIfNonZero(test, L(prefix + "_upper"));
    storeSlot(ctx, output, index);
    ctx.asm.jump(L(prefix + "_done"));
    ctx.asm.emitLabel(L(prefix + "_upper"));
    loadSlot(ctx, index, bound);
    storeSlot(ctx, output, index);
    ctx.asm.jump(L(prefix + "_done"));
    ctx.asm.emitLabel(L(prefix + "_zero"));
    ctx.asm.movImm(index, 0);
    storeSlot(ctx, output, index);
    ctx.asm.emitLabel(L(prefix + "_done"));
    ctx.asm.releaseTemp(test);
    ctx.asm.releaseTemp(limit);
    ctx.asm.releaseTemp(index);
  };
  {
    const array = ctx.asm.allocVarReg();
    const absent = ctx.asm.temp();
    loadSlot(ctx, array, receiver);
    emitListIsThere(ctx, array, absent);
    ctx.asm.releaseTemp(absent);
    ctx.asm.loadHeapSize(array, array);
    storeSlot(ctx, length, array);
    ctx.asm.releaseTemp(array);
  }
  if (args.length > 1)
    normalize(operands[1]!, length, start, true, "start");
  else {
    const zero = ctx.asm.allocVarReg();
    ctx.asm.movImm(zero, 0);
    storeSlot(ctx, start, zero);
    ctx.asm.releaseTemp(zero);
  }
  {
    const remaining = ctx.asm.allocVarReg();
    const first = ctx.asm.allocVarReg();
    loadSlot(ctx, remaining, length);
    loadSlot(ctx, first, start);
    ctx.asm.sub(remaining, remaining, first);
    storeSlot(ctx, newLength, remaining);
    ctx.asm.releaseTemp(first);
    ctx.asm.releaseTemp(remaining);
  }
  if (args.length > 2)
    normalize(operands[2]!, newLength, removedCount, false, "delete");
  else {
    const count = ctx.asm.allocVarReg();
    if (args.length === 2)
      loadSlot(ctx, count, newLength);
    else
      ctx.asm.movImm(count, 0);
    storeSlot(ctx, removedCount, count);
    ctx.asm.releaseTemp(count);
  }
  {
    const count = ctx.asm.allocVarReg();
    const size = ctx.asm.allocVarReg();
    loadSlot(ctx, count, removedCount);
    loadSlot(ctx, size, length);
    ctx.asm.sub(size, size, count);
    ctx.asm.addImm(size, size, insertCount);
    storeSlot(ctx, newLength, size);
    ctx.asm.releaseTemp(size);
    ctx.asm.releaseTemp(count);
  }
  if (insertCount > 0) {
    const size = ctx.asm.allocVarReg();
    const maximum = ctx.asm.allocVarReg();
    const valid = ctx.asm.allocVarReg();
    loadSlot(ctx, size, newLength);
    // Unsigned: on a 32-bit word 0xffffffff is -1, and a signed test rejected every length.
    ctx.asm.movImm(maximum, 0xffffffff);
    ctx.asm.cmp(valid, size, maximum, "ule");
    ctx.asm.jumpIfNonZero(valid, L("valid_length"));
    ctx.asm.releaseTemp(valid);
    ctx.asm.releaseTemp(maximum);
    ctx.asm.releaseTemp(size);
    ctx.runtimeCapabilities.dynamic.errorObject = true;
    ctx.emitStatement({ kind: "throw", expression: { kind: "NewError", message: "Invalid array length" } });
    ctx.asm.emitLabel(L("valid_length"));
  }
  // One result header and one data allocation, independent of the removed count.
  {
    const array = ctx.asm.allocVarReg();
    ctx.asm.allocHeap(array, 16);
    ctx.asm.initHeapHeader(array, HeapKind.Array, 0, null, 0);
    storeSlot(ctx, result, array);
    ctx.asm.releaseTemp(array);
    // Exactly what it holds, as an array literal: a slot nobody filled would keep an old address of that memory.
    const bytes = ctx.asm.allocVarReg();
    loadSlot(ctx, bytes, removedCount);
    ctx.asm.shlImm(bytes, bytes, 3);
    ctx.asm.allocRawDyn(ctx.asm.arg(0), bytes);
    storeSlot(ctx, data, ctx.asm.returnReg);
    ctx.asm.releaseTemp(bytes);
    const header = ctx.asm.allocVarReg();
    const field = ctx.asm.allocVarReg();
    loadSlot(ctx, header, result);
    loadSlot(ctx, field, data);
    ctx.asm.storeArrayDataPtr(header, field);
    loadSlot(ctx, field, removedCount);
    ctx.asm.storeArrayCapacity(header, field);
    ctx.asm.storeHeapSize(header, field);
    ctx.asm.releaseTemp(field);
    ctx.asm.releaseTemp(header);
  }
  {
    const zero = ctx.asm.allocVarReg();
    ctx.asm.movImm(zero, 0);
    storeSlot(ctx, targetStart, zero);
    ctx.asm.releaseTemp(zero);
  }
  emitSpliceCopy(ctx, receiver, result, start, targetStart, removedCount, false, L("removed"));
  if (insertCount > 0) emitGrowTo(ctx, receiver, newLength, L("capacity_done"));
  {
    const from = ctx.asm.allocVarReg();
    const to = ctx.asm.allocVarReg();
    const count = ctx.asm.allocVarReg();
    loadSlot(ctx, from, start);
    loadSlot(ctx, to, removedCount);
    ctx.asm.add(from, from, to);
    storeSlot(ctx, sourceStart, from);
    loadSlot(ctx, to, start);
    ctx.asm.addImm(to, to, insertCount);
    storeSlot(ctx, targetStart, to);
    loadSlot(ctx, count, length);
    ctx.asm.sub(count, count, from);
    storeSlot(ctx, copyCount, count);
    ctx.asm.releaseTemp(count);
    ctx.asm.releaseTemp(to);
    ctx.asm.releaseTemp(from);
  }
  {
    const removed = ctx.asm.allocVarReg();
    const inserted = ctx.asm.allocVarReg();
    const unchanged = ctx.asm.allocVarReg();
    loadSlot(ctx, removed, removedCount);
    ctx.asm.movImm(inserted, insertCount);
    ctx.asm.cmp(unchanged, removed, inserted, "strictEq");
    ctx.asm.jumpIfNonZero(unchanged, L("tail_done"));
    ctx.asm.releaseTemp(unchanged);
    ctx.asm.releaseTemp(inserted);
    ctx.asm.releaseTemp(removed);
  }
  if (insertCount === 0)
    emitSpliceCopy(ctx, receiver, receiver, sourceStart, targetStart, copyCount, false, L("shift"));
  else {
    const count = ctx.asm.allocVarReg();
    const insertion = ctx.asm.allocVarReg();
    const right = ctx.asm.allocVarReg();
    loadSlot(ctx, count, removedCount);
    ctx.asm.movImm(insertion, insertCount);
    ctx.asm.cmp(right, insertion, count, "gt");
    ctx.asm.jumpIfNonZero(right, L("shift_right"));
    ctx.asm.releaseTemp(right);
    ctx.asm.releaseTemp(insertion);
    ctx.asm.releaseTemp(count);
    emitSpliceCopy(ctx, receiver, receiver, sourceStart, targetStart, copyCount, false, L("shift_left"));
    ctx.asm.jump(L("shift_done"));
    ctx.asm.emitLabel(L("shift_right"));
    emitSpliceCopy(ctx, receiver, receiver, sourceStart, targetStart, copyCount, true, L("shift_right"));
    ctx.asm.emitLabel(L("shift_done"));
  }
  ctx.asm.emitLabel(L("tail_done"));
  for (let i = 0; i < insertCount; i++) {
    const pointer = ctx.asm.allocVarReg();
    const offset = ctx.asm.temp();
    const value = ctx.asm.allocVarReg();
    loadSlot(ctx, pointer, receiver);
    ctx.asm.loadArrayDataPtr(pointer, pointer);
    loadSlot(ctx, offset, start);
    ctx.asm.addImm(offset, offset, i);
    ctx.asm.shlImm(offset, offset, 3);
    ctx.asm.add(pointer, pointer, offset);
    loadSlot(ctx, value, operands[i + 3]!);
    ctx.asm.storeToReg(pointer, 0, value);
    ctx.asm.releaseTemp(value);
    ctx.asm.releaseTemp(offset);
    ctx.asm.releaseTemp(pointer);
  }
  // Clear vacated references so shrinking does not retain removed objects in capacity slots.
  {
    // No call inside: the fourth value is a pool temp (three var regs on ARMv7).
    const pointer = ctx.asm.allocVarReg();
    const size = ctx.asm.allocVarReg();
    const old = ctx.asm.allocVarReg();
    const needed = ctx.asm.temp();
    loadSlot(ctx, size, newLength);
    loadSlot(ctx, old, length);
    ctx.asm.cmp(needed, old, size, "gt");
    ctx.asm.jumpIfNonZero(needed, L("clear"));
    ctx.asm.jump(L("clear_done"));
    ctx.asm.emitLabel(L("clear"));
    ctx.asm.sub(old, old, size);
    loadSlot(ctx, pointer, receiver);
    ctx.asm.loadArrayDataPtr(pointer, pointer);
    ctx.asm.shlImm(size, size, 3);
    ctx.asm.add(pointer, pointer, size);
    ctx.asm.emitUndefinedValue(needed);
    ctx.asm.emitLabel(L("clear_loop"));
    ctx.asm.storeToReg(pointer, 0, needed);
    ctx.asm.addImm(pointer, pointer, 8);
    ctx.asm.addImm(old, old, -1);
    ctx.asm.jumpIfNonZero(old, L("clear_loop"));
    ctx.asm.emitLabel(L("clear_done"));
    loadSlot(ctx, pointer, receiver);
    loadSlot(ctx, size, newLength);
    ctx.asm.storeHeapSize(pointer, size);
    ctx.asm.releaseTemp(needed);
    ctx.asm.releaseTemp(old);
    ctx.asm.releaseTemp(size);
    ctx.asm.releaseTemp(pointer);
  }
  const out = ctx.asm.temp();
  loadSlot(ctx, out, result);
  return out;
}
/**
 * __ntsc_async_alloc_frame(slotCount: Literal) → heap object with slotCount*8 bytes
 * Used by async constructors to create the coroutine frame.
 */
export function emitAsyncAllocFrame(
  ctx: EmitterContext,
  args: readonly IRNode[],
): string {
  const slotCountNode = args[0]!;
  if (slotCountNode.kind !== "Literal") {
    throw new Error("[emitter] __ntsc_async_alloc_frame requires a literal slot count");
  }
  const payloadBytes = slotCountNode.value * 8;
  const reg = ctx.asm.allocVarReg();
  ctx.asm.allocHeap(reg, payloadBytes);
  ctx.asm.initHeapHeader(reg, HeapKind.AsyncFrame, 0, null, slotCountNode.value);
  return reg;
}

/**
 * __ntsc_frame_load(frame, slotIndex: Literal) → value at frame[slotIndex]
 */
export function emitAsyncFrameLoad(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const frameReg = ctx.emitExpr(args[0]!, symtab);
  const slotNode = args[1]!;
  if (slotNode.kind !== "Literal") {
    throw new Error("[emitter] __ntsc_frame_load requires a literal slot index");
  }
  const result = ctx.asm.allocVarReg();
  ctx.asm.loadHeapSlot(result, frameReg, slotNode.value);
  ctx.asm.releaseTemp(frameReg);
  return result;
}

/**
 * __ntsc_frame_store(frame, slotIndex: Literal, value) → stores value, returns undefined
 */
export function emitAsyncFrameStore(
  ctx: EmitterContext,
  args: readonly IRNode[],
  symtab: Symtab,
): string {
  const frameReg = ctx.emitExpr(args[0]!, symtab);
  const slotNode = args[1]!;
  if (slotNode.kind !== "Literal") {
    throw new Error("[emitter] __ntsc_frame_store requires a literal slot index");
  }
  ctx.asm.push(frameReg);
  const valueReg = ctx.emitExpr(args[2]!, symtab);
  const frame2 = ctx.asm.temp();
  ctx.asm.pop(frame2);
  ctx.asm.releaseTemp(frameReg);
  ctx.asm.storeHeapSlot(frame2, slotNode.value, valueReg);
  ctx.asm.releaseTemp(valueReg);
  ctx.asm.releaseTemp(frame2);
  const out = ctx.asm.allocVarReg();
  ctx.asm.emitUndefinedValue(out);
  return out;
}

/**
 * `ntsc_method_environment(method, receiver)`: what a class method gets as its environment in a call with that receiver.
 * The receiver, for a method that takes nothing else; otherwise a new record, as a closure of the body may keep it.
 * Its `super` is the method's own (CLASS_METHOD_HOME_SLOT), not the receiver's.
 */
function emitMethodEnvironmentHelper(ctx: EmitterContext): void {
  const { asm } = ctx;
  const record = `.L_rtcore_method_record_${ctx.labelCounter++}`;
  const method = 8, receiver = 16;
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.methodEnvironment);
  const flags = asm.arg(2);
  asm.loadHeapFlags(flags, asm.arg(0));
  asm.andImm(flags, flags, FunctionHeapFlags.ReceiverEnvironment);
  asm.jumpIfZero(flags, record);
  asm.mov(asm.returnReg, asm.arg(1));
  asm.ret();
  asm.emitLabel(record);
  asm.enterFrame(32);
  asm.storeToReg(asm.frameReg, -method, asm.arg(0));
  asm.storeToReg(asm.frameReg, -receiver, asm.arg(1));
  const self = asm.temp(), home = asm.temp(), outer = asm.temp();
  asm.loadFromReg(self, asm.frameReg, -receiver);
  asm.loadFromReg(outer, asm.frameReg, -method);
  asm.loadHeapSlot(home, outer, CLASS_METHOD_HOME_SLOT);
  asm.loadHeapSlot(outer, outer, 1);
  const made = emitObjectAllocFromRegs(ctx, [
    { key: "this", valueReg: self }, { key: "super", valueReg: home }, { key: "outer", valueReg: outer },
  ]);
  for (const reg of [outer, home, self]) asm.releaseTemp(reg);
  asm.mov(asm.returnReg, made);
  asm.releaseTemp(made);
  asm.leaveFrame();
  asm.ret();
}

/**
 * `ntsc_method_object(code, environment, flags)`: the function object of a class method, its home still undefined.
 * A program makes each one once, when the class is evaluated, so its place there is a call and not the whole allocation.
 */
function emitMethodObjectHelper(ctx: EmitterContext): void {
  const { asm } = ctx;
  const code = 8, environment = 16, flags = 24;
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.methodObject);
  asm.enterFrame(32);
  asm.storeToReg(asm.frameReg, -code, asm.arg(0));
  asm.storeToReg(asm.frameReg, -environment, asm.arg(1));
  asm.storeToReg(asm.frameReg, -flags, asm.arg(2));
  const made = asm.temp(), value = asm.temp();
  asm.allocHeap(made, 24);
  asm.initHeapHeader(made, HeapKind.Function, 0, null, FUNCTION_SLOTS);
  asm.loadFromReg(value, asm.frameReg, -flags);
  // The second word of the header (initHeapHeader).
  asm.storeToReg(made, asm.wordSize, value);
  asm.loadFromReg(value, asm.frameReg, -code);
  asm.storeHeapSlot(made, 0, value);
  asm.loadFromReg(value, asm.frameReg, -environment);
  asm.storeHeapSlot(made, 1, value);
  asm.emitUndefinedValue(value);
  asm.storeHeapSlot(made, CLASS_METHOD_HOME_SLOT, value);
  asm.mov(asm.returnReg, made);
  asm.releaseTemp(value);
  asm.releaseTemp(made);
  asm.leaveFrame();
  asm.ret();
}

export function emitFunctionAlloc(
  ctx: EmitterContext,
  functionName: string,
  environmentReg: string,
  flags: number = 0,
): string {
  const reg = ctx.asm.allocVarReg();
  if ((flags & FunctionHeapFlags.ClassMethod) !== 0) {
    ctx.runtimeMethodObjectUsed = true;
    ctx.asm.mov(ctx.asm.arg(1), environmentReg);
    ctx.asm.loadGlobalAddress(ctx.asm.arg(0), ctx.functionSymbol(functionName));
    ctx.asm.movImm(ctx.asm.arg(2), flags);
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.methodObject);
    ctx.asm.mov(reg, ctx.asm.returnReg);
    return reg;
  }
  const fnAddr = ctx.asm.temp();
  ctx.asm.push(environmentReg);
  ctx.asm.allocHeap(reg, 16);
  ctx.asm.initHeapHeader(reg, HeapKind.Function, flags, null, FUNCTION_SLOTS);
  ctx.asm.loadGlobalAddress(fnAddr, ctx.functionSymbol(functionName));
  ctx.asm.storeHeapSlot(reg, 0, fnAddr);
  ctx.asm.pop(environmentReg);
  ctx.asm.storeHeapSlot(reg, 1, environmentReg);
  ctx.asm.releaseTemp(fnAddr);
  return reg;
}

/**
 * Native error objects: `message`, `name`, and the index of the built-in
 * constructor (`__builtin`, an integer), which `instanceof TypeError` reads —
 * the program may change `name`. (The header flags cannot hold it: for a shaped
 * object they are the payload offset.)
 */
const ERROR_OBJECT_KEYS = ["message", "name", "__builtin"];
export const ERROR_BUILTIN_SLOT = 2;

function emitErrorObject(ctx: EmitterContext, name: string, storeMessage: (reg: string) => void): string {
  const reg = ctx.asm.allocVarReg();
  const descriptor = ensureShapeDescriptorEmitted(ctx, createRuntimeShapeDescriptor(ERROR_OBJECT_KEYS));
  ctx.asm.allocHeap(reg, 24);
  ctx.asm.initHeapHeader(reg, HeapKind.Error, 0, descriptor.label, ERROR_OBJECT_KEYS.length);
  storeMessage(reg);
  const nameReg = emitStaticStringValue(ctx, name);
  ctx.asm.storeHeapSlot(reg, 1, nameReg);
  ctx.asm.releaseTemp(nameReg);
  const indexReg = ctx.asm.temp();
  ctx.asm.movImm(indexReg, Math.max(0, builtinErrorIndex(name)));
  ctx.asm.boxIntValue(indexReg, indexReg);
  ctx.asm.storeHeapSlot(reg, ERROR_BUILTIN_SLOT, indexReg);
  ctx.asm.releaseTemp(indexReg);
  return reg;
}

export function emitErrorAlloc(
  ctx: EmitterContext,
  message: string,
  name = "Error",
): string {
  return emitErrorObject(ctx, name, (reg) => {
    const msgReg = emitStaticStringValue(ctx, message);
    ctx.asm.storeHeapSlot(reg, 0, msgReg);
    ctx.asm.releaseTemp(msgReg);
  });
}

/** An Error whose message string waits in a frame slot (the allocation may run the GC). */
export function emitErrorAllocWithMessageSlot(ctx: EmitterContext, messageSlot: string, name = "Error"): string {
  return emitErrorObject(ctx, name, (reg) => {
    const msgReg = ctx.asm.temp();
    loadSlot(ctx, msgReg, messageSlot);
    ctx.asm.storeHeapSlot(reg, 0, msgReg);
    ctx.asm.releaseTemp(msgReg);
  });
}

export function emitPropertyRead(
  ctx: EmitterContext,
  accessNode: IRNode | null,
  objectNode: IRNode,
  property: string | IRNode,
  symtab: Symtab,
  options: PropertyKeyOptions & { optional?: boolean; objectReg?: string } = {},
): string {
  const sourceObjectReg = options.objectReg ?? ctx.emitExpr(objectNode, symtab);
  const objectReg = ctx.asm.allocVarReg();
  ctx.asm.mov(objectReg, sourceObjectReg);
  if (!options.objectReg) ctx.asm.releaseTemp(sourceObjectReg);
  const optional = options.optional ?? false;
  const typedDispatch = getTypedDispatchFromAccess(accessNode);
  const resolution = resolveStaticProperty(ctx, accessNode, objectNode, property, symtab);
  const out = ctx.asm.temp();

  if (optional) {
    const nullish = emitNullishFlag(ctx, objectNode, symtab, objectReg, {
      skipStaticInference: true,
    });
    const id = ctx.ifLabelCounter++;
    const nullishLabel = `.L_rtcore_optional_nullish_${id}`;
    const accessLabel = `.L_rtcore_optional_access_${id}`;
    const doneLabel = `.L_rtcore_optional_done_${id}`;
    ctx.asm.jumpIfNonZero(nullish, nullishLabel);
    ctx.asm.jump(accessLabel);
    ctx.asm.emitLabel(nullishLabel);
    ctx.asm.emitUndefinedValue(out);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(accessLabel);
    if (typedDispatch && typedDispatchKeyIsString(ctx, property, typedDispatch)) {
      const loaded = emitGuardedDispatchRead(ctx, accessNode, objectReg, objectNode, property, typedDispatch, symtab, options);
      ctx.asm.mov(out, loaded);
      ctx.asm.releaseTemp(loaded);
    } else if (resolution?.mode === "array-length") {
      const rawLen = ctx.asm.temp();
      ctx.asm.loadHeapSize(rawLen, objectReg);
      ctx.asm.boxIntValue(out, rawLen);
      ctx.asm.releaseTemp(rawLen);
    } else if (resolution?.mode === "array-slot" && resolution.index != null) {
      ctx.asm.loadArrayElem(out, objectReg, resolution.index);
    } else if (
      resolution?.mode === "shape-slot" &&
      resolution.index != null
    ) {
      ctx.asm.loadHeapSlot(out, objectReg, resolution.index);
    } else {
      const fallback = emitFallbackPropertyRead(
        ctx,
        accessNode,
        objectReg,
        objectNode,
        property,
        symtab,
        options,
      );
      ctx.asm.mov(out, fallback);
      ctx.asm.releaseTemp(fallback);
    }
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.releaseTemp(nullish);
    return out;
  }

  if (typedDispatch && typedDispatchKeyIsString(ctx, property, typedDispatch)) {
    const loaded = emitGuardedDispatchRead(ctx, accessNode, objectReg, objectNode, property, typedDispatch, symtab, options);
    ctx.asm.mov(out, loaded);
    ctx.asm.releaseTemp(loaded);
  } else if (resolution?.mode === "array-length") {
    const rawLen = ctx.asm.temp();
    emitListIsThere(ctx, objectReg, rawLen);
    ctx.asm.loadHeapSize(rawLen, objectReg);
    ctx.asm.boxIntValue(out, rawLen);
    ctx.asm.releaseTemp(rawLen);
  } else if (resolution?.mode === "array-slot" && resolution.index != null) {
    ctx.asm.loadArrayElem(out, objectReg, resolution.index);
  } else if (
    resolution?.mode === "shape-slot" &&
    resolution.index != null
  ) {
    ctx.asm.loadHeapSlot(out, objectReg, resolution.index);
  } else {
    const fallback = emitFallbackPropertyRead(
      ctx,
      accessNode,
      objectReg,
      objectNode,
      property,
      symtab,
      options,
    );
    ctx.asm.mov(out, fallback);
    ctx.asm.releaseTemp(fallback);
  }

  return out;
}

/** Room for the number of elements in the slot WANTED, in the list of the slot LIST: a new buffer only when what it has is short. */
function emitGrowTo(ctx: EmitterContext, list: string, wanted: string, done: string): void {
  const room = ctx.asm.allocVarReg();
  const size = ctx.asm.allocVarReg();
  loadSlot(ctx, room, list);
  ctx.asm.loadArrayCapacity(room, room);
  loadSlot(ctx, size, wanted);
  ctx.asm.cmp(room, size, room, "le");
  ctx.asm.jumpIfNonZero(room, done);
  ctx.runtimeArrayGrowUsed = true;
  // All persistent state is in frame slots before the ABI call.
  loadSlot(ctx, ctx.asm.arg(0), list);
  loadSlot(ctx, ctx.asm.arg(1), wanted);
  ctx.asm.call(RUNTIME_CORE_SYMBOLS.arrayGrow);
  ctx.asm.emitLabel(done);
  ctx.asm.releaseTemp(size);
  ctx.asm.releaseTemp(room);
}

/** Validate ArraySetLength before mutation; dense capacity slots never retain truncated Values. */
function emitArrayLengthWrite(ctx: EmitterContext, arrayReg: string, valueReg: string, symtab: Symtab): void {
  const id = ctx.ifLabelCounter++;
  const L = (suffix: string) => `.L_arr_length_${id}_${suffix}`;
  const receiver = allocFrameSlot(ctx);
  const value = allocFrameSlot(ctx);
  const newLength = allocFrameSlot(ctx);
  const oldLength = allocFrameSlot(ctx);
  storeSlot(ctx, receiver, arrayReg);
  storeSlot(ctx, value, valueReg);
  ctx.runtimeNumberHelpersUsed = true;
  ctx.runtimeCapabilities.dynamic.errorObject = true;
  // Tagged integers stay on a direct, allocation-free validation path.
  {
    const raw = ctx.asm.allocVarReg();
    const flag = ctx.asm.allocVarReg();
    const bound = ctx.asm.allocVarReg();
    loadSlot(ctx, raw, value);
    ctx.asm.isIntValue(flag, raw);
    ctx.asm.jumpIfNonZero(flag, L("integer"));
    ctx.asm.jump(L("convert"));
    ctx.asm.emitLabel(L("integer"));
    ctx.asm.unboxIntValue(raw, raw);
    ctx.asm.movImm(bound, 0);
    ctx.asm.cmp(flag, raw, bound, "lt");
    ctx.asm.jumpIfNonZero(flag, L("invalid"));
    // Non-negative here; unsigned, because 0xffffffff is -1 on a 32-bit word.
    ctx.asm.movImm(bound, 0xffffffff);
    ctx.asm.cmp(flag, raw, bound, "ugt");
    ctx.asm.jumpIfNonZero(flag, L("invalid"));
    storeSlot(ctx, newLength, raw);
    ctx.asm.jump(L("valid"));
    ctx.asm.releaseTemp(bound);
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(raw);
  }
  ctx.asm.emitLabel(L("convert"));
  // ToUint32 followed by numeric equality accepts -0 and integral doubles,
  // and rejects fractions, infinities, NaN and values outside the uint32 range.
  {
    const saved = ctx.asm.callerSavedTempRegs();
    for (const reg of saved)
      ctx.asm.push(reg);
    loadSlot(ctx, ctx.asm.arg(0), value);
    ctx.asm.call("ntsc_value_to_u32_runtime");
    storeSlot(ctx, newLength, ctx.asm.returnReg);
    loadSlot(ctx, ctx.asm.arg(0), value);
    loadSlot(ctx, ctx.asm.arg(1), newLength);
    ctx.asm.boxIntValue(ctx.asm.arg(1), ctx.asm.arg(1));
    ctx.asm.call("ntsc_value_strict_eq_runtime");
    for (let i = saved.length - 1; i >= 0; i--)
      ctx.asm.pop(saved[i]!);
    const comparison = ctx.asm.allocVarReg();
    ctx.asm.mov(comparison, ctx.asm.returnReg);
    const flag = emitTruthyFlag(ctx, { kind: "Identifier", name: "__array_length_comparison" }, symtab, comparison);
    ctx.asm.jumpIfNonZero(flag, L("valid"));
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(comparison);
  }
  ctx.asm.emitLabel(L("invalid"));
  ctx.emitStatement({ kind: "throw", expression: { kind: "NewError", message: "Invalid array length" } });
  ctx.asm.emitLabel(L("valid"));
  {
    const array = ctx.asm.allocVarReg();
    const old = ctx.asm.allocVarReg();
    loadSlot(ctx, array, receiver);
    emitListIsThere(ctx, array, old);
    ctx.asm.loadHeapSize(old, array);
    storeSlot(ctx, oldLength, old);
    ctx.asm.releaseTemp(old);
    ctx.asm.releaseTemp(array);
  }
  emitGrowTo(ctx, receiver, newLength, L("capacity_done"));
  // Fill exactly the interval between old and new lengths: growing exposes
  // undefined, shrinking clears references, and equal lengths require no work.
  {
    // No call inside: the fourth value is a pool temp (three var regs on ARMv7).
    const pointer = ctx.asm.allocVarReg();
    const first = ctx.asm.allocVarReg();
    const count = ctx.asm.allocVarReg();
    const scratch = ctx.asm.temp();
    loadSlot(ctx, first, oldLength);
    loadSlot(ctx, count, newLength);
    ctx.asm.cmp(scratch, first, count, "le");
    ctx.asm.jumpIfNonZero(scratch, L("fill_bounds"));
    ctx.asm.mov(scratch, first);
    ctx.asm.mov(first, count);
    ctx.asm.mov(count, scratch);
    ctx.asm.emitLabel(L("fill_bounds"));
    ctx.asm.sub(count, count, first);
    loadSlot(ctx, pointer, receiver);
    ctx.asm.loadArrayDataPtr(pointer, pointer);
    ctx.asm.shlImm(first, first, 3);
    ctx.asm.add(pointer, pointer, first);
    ctx.asm.emitUndefinedValue(scratch);
    ctx.asm.jumpIfNonZero(count, L("fill_loop"));
    ctx.asm.jump(L("fill_done"));
    ctx.asm.emitLabel(L("fill_loop"));
    ctx.asm.storeToReg(pointer, 0, scratch);
    ctx.asm.addImm(pointer, pointer, 8);
    ctx.asm.addImm(count, count, -1);
    ctx.asm.jumpIfNonZero(count, L("fill_loop"));
    ctx.asm.emitLabel(L("fill_done"));
    loadSlot(ctx, pointer, receiver);
    loadSlot(ctx, first, newLength);
    ctx.asm.storeHeapSize(pointer, first);
    ctx.asm.releaseTemp(scratch);
    ctx.asm.releaseTemp(count);
    ctx.asm.releaseTemp(first);
    ctx.asm.releaseTemp(pointer);
  }
  // Assignment expressions return the original RHS, including boxed -0.
  loadSlot(ctx, valueReg, value);
}
export function emitPropertyWrite(
  ctx: EmitterContext,
  accessNode: IRNode | null,
  objectNode: IRNode,
  property: string | IRNode,
  symtab: Symtab,
  valueReg: string,
  options: PropertyKeyOptions & { objectReg?: string } = {},
): void {
  // Computing a nested receiver can call a property getter helper, which
  // clobbers caller-saved registers holding the already evaluated RHS.
  if (!options.objectReg) {
    ctx.asm.pushAligned(valueReg);
  }
  const sourceObjectReg = options.objectReg ?? ctx.emitExpr(objectNode, symtab);
  // Over-subscribed var registers wrap around (x86_64 has five, and leaked var
  // regs exhaust them inside one statement): the next one can be the value's own
  // register, which the pops below restore over the object (`this.sockets[name]
  // = []` stored into the array). Never the value's register.
  let objectReg = ctx.asm.allocVarReg();
  if (objectReg === valueReg) objectReg = ctx.asm.allocVarReg();
  ctx.asm.mov(objectReg, sourceObjectReg);
  if (!options.objectReg) ctx.asm.releaseTemp(sourceObjectReg);
  if (!options.objectReg) {
    ctx.asm.popAligned(valueReg);
  }
  const typedDispatch = getTypedDispatchFromAccess(accessNode);
  if (typedDispatch && typedDispatchKeyIsString(ctx, property, typedDispatch)) {
    // An object of another shape is written by name (see emitGuardedDispatchRead).
    const shape = typedDispatch.cases[0];
    let shapeDone: string | null = null;
    if (shape?.shapeKeys && shape.shapeKeys.length > 0) {
      const id = ctx.ifLabelCounter++;
      const fastLabel = `.L_rtcore_dispatch_store_ok_${id}`;
      shapeDone = `.L_rtcore_dispatch_store_done_${id}`;
      const valueSlot = allocFrameSlot(ctx);
      storeSlot(ctx, valueSlot, valueReg);
      const matches = emitTypedLayoutShapeMatch(ctx, objectReg, shape.shapeKeys, shape.shapePresence ?? []);
      ctx.asm.jumpIfNonZero(matches, fastLabel);
      ctx.asm.releaseTemp(matches);
      emitFallbackPropertyWrite(ctx, objectReg, property, symtab, valueReg, { ...options, forceStringKey: true });
      loadSlot(ctx, valueReg, valueSlot);
      ctx.asm.jump(shapeDone);
      ctx.asm.emitLabel(fastLabel);
    }
    const wrote = emitTypedDispatchWrite(
      ctx,
      objectReg,
      property,
      typedDispatch,
      symtab,
      valueReg,
      options.keyValueReg,
    );
    ctx.asm.releaseTemp(objectReg);
    if (wrote && shapeDone !== null) ctx.asm.emitLabel(shapeDone);
    if (wrote) return;
    throw new Error("[emit] Typed dispatch write could not resolve key");
  }

  const resolution = resolveStaticProperty(ctx, accessNode, objectNode, property, symtab);
  if (resolution?.mode === "array-length") {
    emitArrayLengthWrite(ctx, objectReg, valueReg, symtab);
    ctx.asm.releaseTemp(objectReg);
    return;
  }
  if (resolution?.mode === "shape-slot" && resolution.index != null) {
    ctx.asm.storeHeapSlot(objectReg, resolution.index, valueReg);
    ctx.asm.releaseTemp(objectReg);
    return;
  }
  if (resolution?.mode === "array-slot" && resolution.index != null) {
    ctx.asm.storeArrayElem(objectReg, resolution.index, valueReg);
    ctx.asm.releaseTemp(objectReg);
    return;
  }
  emitFallbackPropertyWrite(ctx, objectReg, property, symtab, valueReg, options);
  ctx.asm.releaseTemp(objectReg);
}

function jsonTypedColdParseSymbol(schemaId: string): string {
  return `__ntsc_json_parse_schema_cold_${schemaId}`;
}

function jsonTypedCloneSymbol(schemaId: string): string {
  return `__ntsc_json_clone_schema_${schemaId}`;
}

function emitJsonValueKindHelper(ctx: EmitterContext): void {
  if (
    !ctx.runtimeCapabilities.nativeJson.valueKind &&
    !ctx.runtimeCapabilities.nativeJson.stringify &&
    !ctx.runtimeCapabilities.nativeJson.stringifyExtended &&
    !ctx.runtimeJsonValueKindUsed
  ) {
    return;
  }

  const kindId = ctx.labelCounter++;
  const L = (suffix: string) => `.L_rtcore_json_value_kind_${kindId}_${suffix}`;

  ctx.asm.emitGlobalFunction(NATIVE_TS_JSON_INTRINSICS.valueKindApi);
  ctx.asm.enterFrame(0);

  const valueReg = ctx.asm.arg(0);
  const flag = ctx.asm.temp();
  const scratch = ctx.asm.temp();
  const aux = ctx.asm.temp();
  const rawKind = ctx.asm.temp();

  ctx.asm.isIntValue(flag, valueReg);
  ctx.asm.jumpIfNonZero(flag, L("int"));

  ctx.asm.movImm(scratch, VALUE_NULL);
  ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("nullish"));
  ctx.asm.emitUndefinedValue(scratch);
  ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("nullish"));

  ctx.asm.isBoolValue(flag, valueReg);
  ctx.asm.jumpIfNonZero(flag, L("bool"));

  ctx.asm.isRefValue(flag, valueReg);
  ctx.asm.jumpIfNonZero(flag, L("ref"));

  ctx.asm.movImm(rawKind, 10);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("int"));
  ctx.asm.movImm(rawKind, 3);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("nullish"));
  ctx.asm.movImm(scratch, VALUE_NULL);
  ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("null"));
  ctx.asm.movImm(rawKind, 0);
  ctx.asm.jump(L("done"));
  ctx.asm.emitLabel(L("null"));
  ctx.asm.movImm(rawKind, 1);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("bool"));
  ctx.asm.movImm(rawKind, 2);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("ref"));
  ctx.asm.loadHeapKind(scratch, valueReg);

  ctx.asm.movImm(aux, HeapKind.String);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("string"));

  ctx.asm.movImm(aux, HeapKind.Number);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("number"));

  ctx.asm.movImm(aux, HeapKind.Object);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("object"));

  ctx.asm.movImm(aux, HeapKind.Array);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("array"));

  ctx.asm.movImm(aux, HeapKind.Function);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("function"));

  ctx.asm.movImm(aux, HeapKind.Error);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("error"));

  ctx.asm.movImm(rawKind, 10);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("string"));
  ctx.asm.movImm(rawKind, 4);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("number"));
  ctx.asm.movImm(rawKind, 5);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("object"));
  ctx.asm.movImm(rawKind, 6);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("array"));
  ctx.asm.movImm(rawKind, 7);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("function"));
  ctx.asm.movImm(rawKind, 8);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("error"));
  ctx.asm.movImm(rawKind, 9);

  ctx.asm.emitLabel(L("done"));
  ctx.asm.boxIntValue(ctx.asm.returnReg, rawKind);
  ctx.asm.leaveFrame();
  ctx.asm.ret();

  ctx.asm.releaseTemp(rawKind);
  ctx.asm.releaseTemp(aux);
  ctx.asm.releaseTemp(scratch);
  ctx.asm.releaseTemp(flag);
}

function emitJsonObjectKeysHelper(ctx: EmitterContext): void {
  if (
    !ctx.runtimeCapabilities.nativeJson.stringify &&
    !ctx.runtimeCapabilities.nativeJson.stringifyExtended &&
    !ctx.runtimeJsonObjectKeysUsed
  ) {
    return;
  }

  const helperId = ctx.labelCounter++;
  const L = (suffix: string) => `.L_rtcore_json_object_keys_${helperId}_${suffix}`;

  // The helpers come after all the code of the program, when every shape is known.
  const hidesKeys = ctx.runtimeHiddenKeysUsed;

  ctx.asm.emitGlobalFunction(NATIVE_TS_JSON_INTRINSICS.objectKeysApi);
  ctx.asm.enterFrame(hidesKeys ? 48 : 32);
  ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));

  const inputReg = ctx.asm.allocVarReg();
  ctx.asm.loadFromReg(inputReg, ctx.asm.frameReg, -8);
  const shapeReg = ctx.asm.allocVarReg();
  const zeroShape = ctx.asm.temp();
  ctx.asm.movImm(zeroShape, 0);
  ctx.asm.mov(shapeReg, zeroShape);
  ctx.asm.storeToReg(ctx.asm.frameReg, -16, zeroShape);
  // -32: leading shape keys that are not enumerable own keys (an Error's message/name/__builtin).
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, zeroShape);
  if (hidesKeys) ctx.asm.storeToReg(ctx.asm.frameReg, -40, zeroShape);

  const isRef = ctx.asm.temp();
  ctx.asm.isRefValue(isRef, inputReg);
  ctx.asm.jumpIfNonZero(isRef, L("check_kind"));
  ctx.asm.releaseTemp(isRef);
  ctx.asm.jump(L("alloc"));

  ctx.asm.emitLabel(L("check_kind"));
  const kindReg = ctx.asm.temp();
  ctx.asm.loadHeapKind(kindReg, inputReg);
  const objectKind = ctx.asm.temp();
  ctx.asm.movImm(objectKind, HeapKind.Object);
  const isObject = ctx.asm.temp();
  ctx.asm.cmp(isObject, kindReg, objectKind, "strictEq");
  ctx.asm.jumpIfNonZero(isObject, L("load_shape"));
  ctx.asm.releaseTemp(isObject);
  // An Error keeps the extra keys the program wrote (`e.code = ...`) after its hidden three.
  ctx.asm.movImm(objectKind, HeapKind.Error);
  const isError = ctx.asm.temp();
  ctx.asm.cmp(isError, kindReg, objectKind, "strictEq");
  ctx.asm.jumpIfNonZero(isError, L("load_shape_error"));
  // A function: what the program wrote on it.
  ctx.asm.movImm(objectKind, HeapKind.Function);
  ctx.asm.cmp(isError, kindReg, objectKind, "strictEq");
  ctx.asm.jumpIfNonZero(isError, L("load_shape"));
  ctx.asm.releaseTemp(isError);
  ctx.asm.releaseTemp(objectKind);
  ctx.asm.releaseTemp(kindReg);
  ctx.asm.jump(L("alloc"));

  ctx.asm.emitLabel(L("load_shape_error"));
  const hiddenReg = ctx.asm.temp();
  ctx.asm.movImm(hiddenReg, ERROR_OBJECT_KEYS.length);
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, hiddenReg);
  ctx.asm.releaseTemp(hiddenReg);

  ctx.asm.emitLabel(L("load_shape"));
  ctx.asm.loadHeapShape(shapeReg, inputReg);
  const shapePresent = ctx.asm.temp();
  ctx.asm.cmp(shapePresent, shapeReg, zeroShape, "strictNe");
  ctx.asm.jumpIfNonZero(shapePresent, L("load_count"));
  ctx.asm.releaseTemp(shapePresent);
  ctx.asm.jump(L("alloc"));

  ctx.asm.emitLabel(L("load_count"));
  const countReg = ctx.asm.temp();
  ctx.asm.loadFromReg(countReg, shapeReg, 0);
  const hiddenCount = ctx.asm.temp();
  ctx.asm.loadFromReg(hiddenCount, ctx.asm.frameReg, -32);
  ctx.asm.sub(countReg, countReg, hiddenCount);
  ctx.asm.releaseTemp(hiddenCount);
  ctx.asm.storeToReg(ctx.asm.frameReg, -16, countReg);
  ctx.asm.releaseTemp(countReg);

  ctx.asm.emitLabel(L("alloc"));
  const arrayReg = ctx.asm.allocVarReg();
  ctx.asm.allocHeap(arrayReg, 16);
  ctx.asm.initHeapHeader(arrayReg, HeapKind.Array, 0, null, 0);
  const countForSize = ctx.asm.temp();
  ctx.asm.loadFromReg(countForSize, ctx.asm.frameReg, -16);
  ctx.asm.storeFieldSlot(arrayReg, 24, countForSize);

  const eightReg = ctx.asm.temp();
  const allocBytesReg = ctx.asm.temp();
  ctx.asm.movImm(eightReg, 8);
  ctx.asm.mul(allocBytesReg, countForSize, eightReg);
  ctx.asm.push(arrayReg);
  ctx.asm.push(shapeReg);
  ctx.asm.allocRawDyn(ctx.asm.returnReg, allocBytesReg);
  // A saved temporary may be the ABI return register (rax on x86_64).
  // Preserve the allocation independently before restoring those temporaries.
  ctx.asm.storeToReg(ctx.asm.frameReg, -24, ctx.asm.returnReg);
  ctx.asm.pop(shapeReg);
  ctx.asm.pop(arrayReg);
  ctx.asm.loadFromReg(ctx.asm.returnReg, ctx.asm.frameReg, -24);
  ctx.asm.storeArrayDataPtr(arrayReg, ctx.asm.returnReg);
  // Room for exactly the keys, as an array literal.
  ctx.asm.loadFromReg(countForSize, ctx.asm.frameReg, -16);
  ctx.asm.storeArrayCapacity(arrayReg, countForSize);
  ctx.asm.releaseTemp(allocBytesReg);

  const zeroCount = ctx.asm.temp();
  ctx.asm.movImm(zeroCount, 0);
  const hasEntries = ctx.asm.temp();
  ctx.asm.cmp(hasEntries, countForSize, zeroCount, "gt");
  ctx.asm.jumpIfNonZero(hasEntries, L("loop_setup"));
  ctx.asm.releaseTemp(hasEntries);
  ctx.asm.releaseTemp(zeroCount);
  ctx.asm.releaseTemp(eightReg);
  ctx.asm.releaseTemp(countForSize);
  ctx.asm.mov(ctx.asm.returnReg, arrayReg);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("loop_setup"));
  const indexReg = ctx.asm.allocVarReg();
  ctx.asm.movImm(indexReg, 0);

  ctx.asm.emitLabel(L("loop"));
  const loopCount = ctx.asm.temp();
  ctx.asm.loadFromReg(loopCount, ctx.asm.frameReg, -16);
  const exhausted = ctx.asm.temp();
  ctx.asm.cmp(exhausted, indexReg, loopCount, "ge");
  ctx.asm.jumpIfNonZero(exhausted, L("return_array"));
  ctx.asm.releaseTemp(exhausted);

  const keyString = ctx.asm.temp();
  const shapeIndex = ctx.asm.temp();
  ctx.asm.loadFromReg(shapeIndex, ctx.asm.frameReg, -32);
  ctx.asm.add(shapeIndex, shapeIndex, indexReg);
  ctx.asm.loadShapeKeyValueDyn(keyString, shapeReg, shapeIndex);
  ctx.asm.releaseTemp(shapeIndex);
  if (hidesKeys) {
    // -40: how many keys the list has so far.
    ctx.asm.jumpIfZero(keyString, L("next"));
    const listed = ctx.asm.temp();
    ctx.asm.loadFromReg(listed, ctx.asm.frameReg, -40);
    ctx.asm.storeArrayElemDyn(arrayReg, listed, keyString);
    ctx.asm.addImm(listed, listed, 1);
    ctx.asm.storeToReg(ctx.asm.frameReg, -40, listed);
    ctx.asm.releaseTemp(listed);
  } else {
    ctx.asm.storeArrayElemDyn(arrayReg, indexReg, keyString);
  }
  if (hidesKeys) ctx.asm.emitLabel(L("next"));
  ctx.asm.releaseTemp(keyString);
  ctx.asm.releaseTemp(loopCount);
  ctx.asm.addImm(indexReg, indexReg, 1);
  ctx.asm.jump(L("loop"));

  ctx.asm.emitLabel(L("return_array"));
  if (hidesKeys) {
    const listed = ctx.asm.temp();
    ctx.asm.loadFromReg(listed, ctx.asm.frameReg, -40);
    ctx.asm.storeFieldSlot(arrayReg, 24, listed);
    ctx.asm.releaseTemp(listed);
  }
  ctx.asm.mov(ctx.asm.returnReg, arrayReg);
  ctx.asm.emitLabel(L("done"));
  ctx.asm.leaveFrame();
  ctx.asm.ret();
  ctx.asm.releaseTemp(zeroShape);
}

function emitNativeJsonTypedParseHelper(ctx: EmitterContext): void {
  if (ctx.nativeJsonTypedSchemaBlobs.size === 0) return;

  const cacheSchemaLabel = "_ntsc_json_typed_cache_schema";
  const cacheTextLabel = "_ntsc_json_typed_cache_text";
  const cacheTemplateLabel = "_ntsc_json_typed_cache_template";
  ctx.asm.addBss(cacheSchemaLabel, 8);
  ctx.asm.addBss(cacheTextLabel, 8);
  ctx.asm.addBss(cacheTemplateLabel, 8);

  const schemaEntries = [...ctx.nativeJsonTypedSchemaBlobs.entries()];
  const helperId = ctx.labelCounter++;
  const hitLabel = `.L_rtcore_json_typed_hit_${helperId}`;
  const missDispatchLabel = `.L_rtcore_json_typed_miss_dispatch_${helperId}`;
  const doneLabel = `.L_rtcore_json_typed_done_${helperId}`;
  const unknownLabel = `.L_rtcore_json_typed_unknown_${helperId}`;
  const parsedLabel = `.L_rtcore_json_typed_parsed_${helperId}`;
  const againLabel = `.L_rtcore_json_typed_again_${helperId}`;
  const cloneDispatchPrefix = `.L_rtcore_json_typed_clone_${helperId}_`;

  ctx.asm.emitGlobalFunction(NATIVE_TS_JSON_INTRINSICS.parseTypedNative);
  ctx.asm.enterFrame(16);
  ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));
  ctx.asm.storeToReg(ctx.asm.frameReg, -16, ctx.asm.arg(1));

  const textReg = ctx.asm.allocVarReg();
  const schemaReg = ctx.asm.allocVarReg();
  ctx.asm.loadFromReg(textReg, ctx.asm.frameReg, -8);
  ctx.asm.loadFromReg(schemaReg, ctx.asm.frameReg, -16);

  const zeroReg = ctx.asm.temp();
  ctx.asm.movImm(zeroReg, 0);
  const cachedSchema = ctx.asm.temp();
  const cachedText = ctx.asm.temp();
  const cachedTemplate = ctx.asm.temp();
  ctx.asm.loadMem(cachedSchema, cacheSchemaLabel);
  ctx.asm.loadMem(cachedText, cacheTextLabel);
  ctx.asm.loadMem(cachedTemplate, cacheTemplateLabel);
  const schemaMatches = ctx.asm.temp();
  const textMatches = ctx.asm.temp();
  const templatePresent = ctx.asm.temp();
  const hitCandidate = ctx.asm.temp();
  ctx.asm.cmp(schemaMatches, schemaReg, cachedSchema, "strictEq");
  ctx.asm.cmp(textMatches, textReg, cachedText, "strictEq");
  ctx.asm.cmp(templatePresent, cachedTemplate, zeroReg, "strictNe");
  ctx.asm.and(hitCandidate, schemaMatches, textMatches);
  ctx.asm.and(hitCandidate, hitCandidate, templatePresent);
  ctx.asm.jumpIfNonZero(hitCandidate, hitLabel);
  ctx.asm.releaseTemp(hitCandidate);
  ctx.asm.releaseTemp(templatePresent);
  ctx.asm.releaseTemp(textMatches);
  ctx.asm.releaseTemp(schemaMatches);
  ctx.asm.releaseTemp(cachedTemplate);
  ctx.asm.releaseTemp(cachedText);
  ctx.asm.releaseTemp(cachedSchema);
  ctx.asm.jump(missDispatchLabel);

  ctx.asm.emitLabel(hitLabel);
  for (let index = 0; index < schemaEntries.length; index++) {
    const [schemaId, blob] = schemaEntries[index]!;
    const nextLabel = `.L_rtcore_json_typed_hit_next_${helperId}_${index}`;
    const blobReg = emitStaticStringValue(ctx, blob);
    const isMatch = ctx.asm.temp();
    ctx.asm.cmp(isMatch, schemaReg, blobReg, "strictEq");
    ctx.asm.releaseTemp(blobReg);
    ctx.asm.jumpIfNonZero(isMatch, `${cloneDispatchPrefix}${schemaId}`);
    ctx.asm.releaseTemp(isMatch);
    ctx.asm.jump(nextLabel);
    ctx.asm.emitLabel(nextLabel);
  }
  ctx.asm.jump(unknownLabel);

  ctx.asm.emitLabel(missDispatchLabel);
  for (let index = 0; index < schemaEntries.length; index++) {
    const [schemaId, blob] = schemaEntries[index]!;
    const nextLabel = `.L_rtcore_json_typed_miss_next_${helperId}_${index}`;
    const blobReg = emitStaticStringValue(ctx, blob);
    const isMatch = ctx.asm.temp();
    ctx.asm.cmp(isMatch, schemaReg, blobReg, "strictEq");
    ctx.asm.releaseTemp(blobReg);
    ctx.asm.jumpIfNonZero(isMatch, `.L_rtcore_json_typed_parse_${helperId}_${schemaId}`);
    ctx.asm.releaseTemp(isMatch);
    ctx.asm.jump(nextLabel);
    ctx.asm.emitLabel(nextLabel);
  }
  ctx.asm.jump(unknownLabel);

  for (const [schemaId] of schemaEntries) {
    ctx.asm.emitLabel(`.L_rtcore_json_typed_parse_${helperId}_${schemaId}`);
    ctx.asm.emitUndefinedValue(ctx.asm.arg(0));
    ctx.asm.mov(ctx.asm.arg(1), textReg);
    ctx.asm.call(jsonTypedColdParseSymbol(schemaId));
    ctx.asm.jump(parsedLabel);
  }

  // A text is seldom read twice. The first time only the text is noted and the answer goes as it is; the second time what was read
  // becomes the template, and from then on each one is a copy of it.
  ctx.asm.emitLabel(parsedLabel);
  const seenSchema = ctx.asm.temp();
  const seenText = ctx.asm.temp();
  ctx.asm.loadMem(seenSchema, cacheSchemaLabel);
  ctx.asm.loadMem(seenText, cacheTextLabel);
  ctx.asm.cmp(seenSchema, schemaReg, seenSchema, "strictEq");
  ctx.asm.cmp(seenText, textReg, seenText, "strictEq");
  ctx.asm.and(seenSchema, seenSchema, seenText);
  ctx.asm.jumpIfNonZero(seenSchema, againLabel);
  ctx.asm.storeMem(cacheSchemaLabel, schemaReg);
  ctx.asm.storeMem(cacheTextLabel, textReg);
  ctx.asm.movImm(seenText, 0);
  ctx.asm.storeMem(cacheTemplateLabel, seenText);
  ctx.asm.releaseTemp(seenText);
  ctx.asm.releaseTemp(seenSchema);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(againLabel);
  ctx.asm.storeMem(cacheTemplateLabel, ctx.asm.returnReg);
  ctx.asm.jump(hitLabel);

  for (const [schemaId] of schemaEntries) {
    ctx.asm.emitLabel(`${cloneDispatchPrefix}${schemaId}`);
    const templateReg = ctx.asm.temp();
    ctx.asm.loadMem(templateReg, cacheTemplateLabel);
    ctx.asm.emitUndefinedValue(ctx.asm.arg(0));
    ctx.asm.mov(ctx.asm.arg(1), templateReg);
    ctx.asm.releaseTemp(templateReg);
    ctx.asm.call(jsonTypedCloneSymbol(schemaId));
    ctx.asm.jump(doneLabel);
  }

  ctx.asm.emitLabel(unknownLabel);
  ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
  ctx.asm.emitLabel(doneLabel);
  ctx.asm.leaveFrame();
  ctx.asm.ret();
  ctx.asm.releaseTemp(zeroReg);
}

/**
 * ntsc_array_grow(list, wanted): a buffer with twice the capacity, at least 4 and at least `wanted`. What the
 * list has not filled is zero: the collector reads a buffer to its end, and an address left there by the last owner of the
 * memory would hold objects that nobody uses.
 */
export function emitArrayGrowHelper(ctx: EmitterContext): void {
  if (!ctx.runtimeArrayGrowUsed) return;
  const id = ctx.labelCounter++;
  const L = (suffix: string) => `.L_rtcore_array_grow_${id}_${suffix}`;
  const { asm } = ctx;
  const [a0, a1, a2, a3] = [asm.arg(0), asm.arg(1), asm.arg(2), asm.arg(3)];
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.arrayGrow);
  // -8 list, -16 elements, -24 new capacity.
  asm.enterFrame(32);
  asm.storeToReg(asm.frameReg, -8, a0);
  asm.loadArrayCapacity(a2, a0);
  asm.shlImm(a2, a2, 1);
  asm.movImm(a3, 4);
  asm.cmp(a3, a2, a3, "ge");
  asm.jumpIfNonZero(a3, L("floor"));
  asm.movImm(a2, 4);
  asm.emitLabel(L("floor"));
  asm.cmp(a3, a2, a1, "ge");
  asm.jumpIfNonZero(a3, L("fits"));
  asm.mov(a2, a1);
  asm.emitLabel(L("fits"));
  asm.loadHeapSize(a1, a0);
  asm.storeToReg(asm.frameReg, -16, a1);
  asm.storeToReg(asm.frameReg, -24, a2);
  asm.shlImm(a1, a2, 3);
  asm.allocRawDyn(a0, a1);
  asm.loadFromReg(a1, asm.frameReg, -8);
  asm.loadFromReg(a2, asm.frameReg, -16);
  asm.shlImm(a2, a2, 3);
  asm.loadArrayDataPtr(a1, a1);
  asm.call("memcpy");
  asm.mov(a0, asm.returnReg);
  asm.loadFromReg(a1, asm.frameReg, -8);
  asm.loadFromReg(a2, asm.frameReg, -24);
  asm.storeArrayDataPtr(a1, a0);
  asm.storeArrayCapacity(a1, a2);
  asm.loadFromReg(a1, asm.frameReg, -16);
  asm.sub(a2, a2, a1);
  asm.shlImm(a2, a2, 3);
  asm.shlImm(a1, a1, 3);
  asm.add(a0, a0, a1);
  asm.movImm(a1, 0);
  asm.call("memset");
  asm.leaveFrame();
  asm.ret();
}

function emitHasPropertyHelper(ctx: EmitterContext): void {
  const id = ctx.labelCounter++;
  const L = (suffix: string) => `.L_rtcore_has_property_${id}_${suffix}`;
  const lengthLabel = ctx.asm.addData("length");
  const typeErrorLabel = ctx.asm.addData("TypeError: right operand of 'in' must be an object");
  const a0 = ctx.asm.arg(0);
  const a1 = ctx.asm.arg(1);
  const a2 = ctx.asm.arg(2);
  const a3 = ctx.asm.arg(3);

  ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.hasProperty);
  // -8 receiver, -16 C-string key, -24 strtol end pointer, -32 scan/index.
  ctx.asm.enterFrame(32);
  ctx.asm.storeToReg(ctx.asm.frameReg, -8, a0);
  ctx.asm.storeToReg(ctx.asm.frameReg, -16, a1);
  ctx.asm.isRefValue(a2, a0);
  ctx.asm.jumpIfZero(a2, L("type_error"));
  ctx.asm.loadHeapKind(a2, a0);
  ctx.asm.movImm(a3, HeapKind.Array);
  ctx.asm.cmp(a3, a2, a3, "strictEq");
  ctx.asm.jumpIfNonZero(a3, L("array"));
  for (const kind of [HeapKind.Object, HeapKind.Function, HeapKind.Error]) {
    ctx.asm.movImm(a3, kind);
    ctx.asm.cmp(a3, a2, a3, "strictEq");
    ctx.asm.jumpIfNonZero(a3, L("shape_start"));
  }
  ctx.asm.jump(L("type_error"));

  ctx.asm.emitLabel(L("array"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -16);
  ctx.asm.loadGlobalAddress(a1, lengthLabel);
  ctx.asm.call("strcmp");
  ctx.asm.jumpIfZero(ctx.asm.returnReg, L("present"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -16);
  ctx.asm.loadFromRegSized(a1, a0, 0, 1, false);
  ctx.asm.movImm(a2, 48);
  ctx.asm.cmp(a3, a1, a2, "strictEq");
  ctx.asm.jumpIfNonZero(a3, L("array_zero"));
  ctx.asm.movImm(a2, 49);
  ctx.asm.cmp(a3, a1, a2, "lt");
  ctx.asm.jumpIfNonZero(a3, L("shape_start"));
  ctx.asm.movImm(a2, 57);
  ctx.asm.cmp(a3, a1, a2, "gt");
  ctx.asm.jumpIfNonZero(a3, L("shape_start"));
  ctx.asm.addImm(a1, ctx.asm.frameReg, -24);
  ctx.asm.movImm(a2, 10);
  ctx.asm.call("strtol");
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, ctx.asm.returnReg);
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -24);
  ctx.asm.loadFromRegSized(a1, a0, 0, 1, false);
  ctx.asm.jumpIfNonZero(a1, L("shape_start"));
  ctx.asm.jump(L("array_bounds"));

  ctx.asm.emitLabel(L("array_zero"));
  ctx.asm.loadFromRegSized(a1, a0, 1, 1, false);
  ctx.asm.jumpIfNonZero(a1, L("shape_start"));
  ctx.asm.movImm(a1, 0);
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, a1);
  ctx.asm.emitLabel(L("array_bounds"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -8);
  ctx.asm.loadHeapSize(a1, a0);
  ctx.asm.loadFromReg(a2, ctx.asm.frameReg, -32);
  ctx.asm.cmp(a3, a2, a1, "lt");
  ctx.asm.jumpIfNonZero(a3, L("present"));

  ctx.asm.emitLabel(L("shape_start"));
  ctx.asm.movImm(a0, 0);
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, a0);
  ctx.asm.emitLabel(L("shape_loop"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -8);
  ctx.asm.loadHeapShape(a0, a0);
  ctx.asm.jumpIfZero(a0, L("absent"));
  ctx.asm.loadFromReg(a1, ctx.asm.frameReg, -32);
  ctx.asm.loadFromReg(a2, a0, 0);
  ctx.asm.cmp(a3, a1, a2, "ge");
  const readsAccessors = ctx.functionNames.has(ACCESSOR_RUNTIME.pair);
  ctx.asm.jumpIfNonZero(a3, L(readsAccessors ? "accessor" : "absent"));
  ctx.asm.loadShapeKeyPtrDyn(a2, a0, a1);
  ctx.asm.mov(a0, a2);
  ctx.asm.loadFromReg(a1, ctx.asm.frameReg, -16);
  ctx.asm.call("strcmp");
  ctx.asm.jumpIfZero(ctx.asm.returnReg, L("shape_hit"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -32);
  ctx.asm.addImm(a0, a0, 1);
  ctx.asm.storeToReg(ctx.asm.frameReg, -32, a0);
  ctx.asm.jump(L("shape_loop"));

  ctx.asm.emitLabel(L("shape_hit"));
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -8);
  ctx.asm.loadHeapShape(a0, a0);
  ctx.asm.loadFromReg(a1, a0, 0);
  ctx.asm.shlImm(a1, a1, 4);
  ctx.asm.addImm(a1, a1, 8);
  ctx.asm.add(a0, a0, a1);
  ctx.asm.loadFromReg(a0, a0, 0);
  ctx.asm.jumpIfZero(a0, L("present"));
  ctx.asm.loadFromReg(a2, ctx.asm.frameReg, -32);
  ctx.asm.shlImm(a2, a2, 4);
  ctx.asm.add(a0, a0, a2);
  ctx.asm.loadFromReg(a1, a0, 0);
  ctx.asm.movImm(a2, 0);
  ctx.asm.cmp(a3, a1, a2, "lt");
  ctx.asm.jumpIfNonZero(a3, L("present"));
  ctx.asm.loadFromReg(a2, a0, 8);
  ctx.asm.movImm(a3, 1);
  ctx.asm.shl(a3, a3, a2);
  ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -8);
  ctx.asm.add(a0, a0, a1);
  ctx.asm.loadFromReg(a0, a0, 0);
  ctx.asm.and(a0, a0, a3);
  ctx.asm.jumpIfZero(a0, L("absent"));
  ctx.asm.jump(L("present"));
  if (readsAccessors) {
    ctx.asm.emitLabel(L("accessor"));
    callWithName(ctx, ACCESSOR_RUNTIME.pair);
    ctx.asm.jumpIfZero(ctx.asm.returnReg, L("absent"));
    ctx.asm.jump(L("present"));
  }

  ctx.asm.emitLabel(L("type_error"));
  ctx.asm.loadGlobalAddress(a0, typeErrorLabel);
  ctx.asm.call("puts");
  ctx.asm.movImm(a0, 1);
  ctx.asm.call("exit");

  ctx.asm.emitLabel(L("absent"));
  ctx.asm.movImm(ctx.asm.returnReg, 0);
  ctx.asm.boxBoolValue(ctx.asm.returnReg, ctx.asm.returnReg);
  ctx.asm.jump(L("done"));
  ctx.asm.emitLabel(L("present"));
  ctx.asm.movImm(ctx.asm.returnReg, 1);
  ctx.asm.boxBoolValue(ctx.asm.returnReg, ctx.asm.returnReg);
  ctx.asm.emitLabel(L("done"));
  ctx.asm.leaveFrame();
  ctx.asm.ret();
}

/** What stands before the descriptor of an object that gained a key (features/objects/runtime/expando.ts, __NTSC_EXPANDO_MAGIC). */
const OWN_DESCRIPTOR_MAGIC = 87395438548312;
/** Value-ABI function of the objects runtime that adds a key to an object. */
const OBJECT_ADD_KEY_RUNTIME = "ntsc_object_add_key_runtime";
/** The functions of `get`/`set` in an object literal (features/objects/runtime/accessors.ts), in the programs that write one. */
const ACCESSOR_RUNTIME = {
  pair: "ntsc_object_accessor_pair", name: "ntsc_object_accessor_name",
  get: "ntsc_object_accessor_get", set: "ntsc_object_accessor_set", noSetter: "ntsc_object_accessor_no_setter",
};

/** Asks `runtime` for something of the name at -16 of the frame in the object at -8. */
function callWithName(ctx: EmitterContext, runtime: string): void {
  ctx.asm.loadFromReg(ctx.asm.arg(0), ctx.asm.frameReg, -8);
  ctx.asm.loadFromReg(ctx.asm.arg(1), ctx.asm.frameReg, -16);
  ctx.asm.call(runtime);
}

/** No slot has the name: goes on with the object in argument 0 and the getter (setter) of the pair that answers to it in argument 1, or to `missing`. */
function emitFindAccessor(ctx: EmitterContext, kind: "get" | "set", missing: string): void {
  callWithName(ctx, ACCESSOR_RUNTIME.pair);
  ctx.asm.jumpIfZero(ctx.asm.returnReg, missing);
  ctx.asm.loadFromReg(ctx.asm.arg(1), ctx.asm.returnReg, kind === "get" ? 0 : 8);
  ctx.asm.loadFromReg(ctx.asm.arg(0), ctx.asm.frameReg, -8);
}
/** Value-ABI function of the native:process runtime for an exception no try caught. */
const PROCESS_UNCAUGHT_RUNTIME = "ntsc_process_uncaught_runtime";
/** Value-ABI function of the async runtime: the line that says which promise failed, "" when it was not one. */
const ASYNC_UNCAUGHT_PLACE_RUNTIME = "ntsc_async_uncaught_place_runtime";

/** Writes what was thrown: a text, or the `name: message` of an error. Anything else has no text to show here. */
function emitUncaughtText(ctx: EmitterContext): void {
  const { asm } = ctx, value = asm.arg(0), scratch = asm.arg(1), wanted = asm.arg(2);
  const done = `.L_uncaught_done_${ctx.labelCounter++}`, thrownText = `${done}_text`;
  const loadThrown = (): void => { asm.loadFromReg(value, asm.frameReg, -8); };
  /** Goes to `no` unless the value is a heap object of this kind. */
  const expectKind = (kind: HeapKind, no: string): void => {
    asm.isRefValue(scratch, value);
    asm.jumpIfZero(scratch, no);
    asm.loadHeapKind(scratch, value);
    asm.movImm(wanted, kind);
    asm.cmp(scratch, scratch, wanted, "strictEq");
    asm.jumpIfZero(scratch, no);
  };
  const writeText = (): void => {
    const text = asm.temp();
    emitStringOut(ctx, text, value);
    asm.loadStringDataPtr(text, text);
    asm.writeStdoutFromPtr(text);
    asm.releaseTemp(text);
  };
  asm.loadMem(value, "_ntsc_exception_value");
  asm.storeToReg(asm.frameReg, -8, value);
  const notText = `${done}_object`;
  expectKind(HeapKind.String, notText);
  asm.jump(thrownText);
  asm.emitLabel(notText);
  asm.isRefValue(scratch, value);
  asm.jumpIfZero(scratch, done);
  ctx.runtimePropertyFallbackCallEmitted = true;
  for (const [key, after] of [["name", ": "], ["message", "\n"]] as const) {
    const absent = `${done}_${key}`;
    loadThrown();
    asm.loadGlobalAddress(asm.arg(1), asm.addData(key));
    asm.call(RUNTIME_CORE_SYMBOLS.getProperty);
    asm.mov(value, asm.returnReg);
    expectKind(HeapKind.String, absent);
    writeText();
    ctx.writeStdoutSafe(asm.addData(after));
    asm.emitLabel(absent);
  }
  asm.jump(done);
  asm.emitLabel(thrownText);
  loadThrown();
  writeText();
  ctx.writeStdoutSafe(asm.addData("\n"));
  asm.emitLabel(done);
  if (ctx.functionNames.has(ASYNC_UNCAUGHT_PLACE_RUNTIME)) {
    asm.call(ASYNC_UNCAUGHT_PLACE_RUNTIME);
    asm.mov(value, asm.returnReg);
    writeText();
  }
}

export function emitRuntimeCoreHelpers(ctx: EmitterContext): void {
  emitJsonValueKindHelper(ctx);
  emitJsonObjectKeysHelper(ctx);
  emitNativeJsonTypedParseHelper(ctx);
  if (ctx.currentJmpBufBssAdded) {
    const messageLabel = ctx.asm.addData("[runtime] uncaught exception\n");
    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.trapUncaughtException);
    ctx.asm.enterFrame(16);
    const exitCode = ctx.asm.temp();
    ctx.asm.movImm(exitCode, 1);
    ctx.asm.storeMem("_ntsc_uncaught_exception_exit_code", exitCode);
    ctx.asm.releaseTemp(exitCode);
    // With native:process woven, Node's fatal exception path takes over: the
    // error reaches 'uncaughtException' or stderr, then 'exit' (never returns).
    if (ctx.functionNames.has(PROCESS_UNCAUGHT_RUNTIME)) {
      ctx.asm.loadMem(ctx.asm.arg(0), "_ntsc_exception_value");
      ctx.asm.call(PROCESS_UNCAUGHT_RUNTIME);
    }
    ctx.writeStdoutSafe(messageLabel);
    if (needsHeapCoreRuntime(ctx.runtimeCapabilities.dynamic)) emitUncaughtText(ctx);
    // An uncaught exception must terminate the program deterministically with a
    // non-zero exit code. Returning from the trap would resume execution in an
    // undefined post-throw state — previously this either fell through to the
    // next statement or crashed with SIGSEGV nondeterministically. Exit now.
    const trapExitCode = ctx.asm.temp();
    ctx.asm.movImm(trapExitCode, 1);
    ctx.asm.mov(ctx.asm.arg(0), trapExitCode);
    ctx.asm.releaseTemp(trapExitCode);
    ctx.asm.call("exit");
    // Unreachable (exit never returns); kept so the function stays well-formed.
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.leaveFrame();
    ctx.asm.ret();
  }
  // Properties added after creation (see features/objects/runtime/expando.ts):
  // only when the program has the runtime that builds the object's descriptor, which also empties the table of known names.
  const expandoEnabled = ctx.functionNames.has(OBJECT_ADD_KEY_RUNTIME);
  if (expandoEnabled) ctx.asm.addBss(GETPROP_IC_TABLE_LABEL, GETPROP_IC_TABLE_BYTES);
  if (!needsHeapCoreRuntime(ctx.runtimeCapabilities.dynamic)) return;
  if (ctx.runtimePropertyPresenceCallEmitted) emitHasPropertyHelper(ctx);
  if (ctx.runtimeMethodEnvironmentUsed) emitMethodEnvironmentHelper(ctx);
  if (ctx.runtimeMethodObjectUsed) emitMethodObjectHelper(ctx);

  if (ctx.runtimePropertyFallbackCallEmitted) {
    // F3 v5: inline cache do get_property — default ON (opt-out NTSC_GETPROP_IC=0).
    // Ver o bloco grande em notArrayLabel para a causa-raiz das v1-v4 e o
    // porquê deste desenho não pedir temps ao pool. Gates: smoke Android
    // 5/5 + smoke macOS + matriz completa + bench A/B (doc 08 fase B).
    const emitGetpropIc = process.env.NTSC_GETPROP_IC !== "0";
    const helperId = ctx.labelCounter++;
    const loopLabel = `.L_rtcore_get_property_loop_${helperId}`;
    const hitLabel = `.L_rtcore_get_property_hit_${helperId}`;
    const icLoadLabel = `.L_rtcore_get_property_ic_load_${helperId}`;
    const doneLabel = `.L_rtcore_get_property_done_${helperId}`;
    const nullLabel = `.L_rtcore_get_property_null_${helperId}`;
    const accessorLabel = `.L_rtcore_get_property_accessor_${helperId}`;
    const arrayLabel = `.L_rtcore_get_property_array_${helperId}`;
    const arrayIndexHit = `.L_rtcore_get_property_array_index_${helperId}`;
    const notArrayLabel = `.L_rtcore_get_property_not_array_${helperId}`;
    const arrayLengthHit = `.L_rtcore_get_property_array_length_${helperId}`;
    const lengthLabel = ctx.asm.addData("length");
    const exhaustedLabel = `.L_rtcore_get_property_exhausted_${helperId}`;
    // Only where the leaf probe answers a remembered absence: the framed probe takes the index as found.
    const cachesAbsence = emitGetpropIc && ctx.asm.wordSize === 8 && ctx.asm.argRegCount >= 6;

    const framedLabel = `.L_rtcore_get_property_framed_${helperId}`;
    const setFramedLabel = `.L_rtcore_set_property_framed_${helperId}`;
    if (ctx.runtimePropertySiteUsed) {
      ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.getPropertyAt);
      emitPropertyProbe(ctx, "read", framedLabel);
      ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.setPropertyAt);
      emitPropertyProbe(ctx, "write", setFramedLabel);
    }
    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.getProperty);
    if (cachesAbsence) emitPropertyProbe(ctx, "read", null);
    ctx.asm.emitLabel(framedLabel);
    // 48 bytes: -8 object, -16 key, -24 scan index, -32 IC entry addr,
    // -40 IC key-pointer scratch (the last two only used when the IC is on;
    // they exist unconditionally so the frame layout does not depend on a flag).
    ctx.asm.enterFrame(48);
    ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));
    ctx.asm.storeToReg(ctx.asm.frameReg, -16, ctx.asm.arg(1));

    const objectReg = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectReg, ctx.asm.frameReg, -8);
    const isRef = ctx.asm.temp();
    ctx.asm.isRefValue(isRef, objectReg);
    const zeroReg = ctx.asm.temp();
    ctx.asm.movImm(zeroReg, 0);
    const objectIsNotRef = ctx.asm.temp();
    ctx.asm.cmp(objectIsNotRef, isRef, zeroReg, "strictEq");
    ctx.asm.jumpIfNonZero(objectIsNotRef, nullLabel);
    ctx.asm.releaseTemp(objectIsNotRef);
    ctx.asm.releaseTemp(zeroReg);
    ctx.asm.releaseTemp(isRef);

    const kindReg = ctx.asm.temp();
    ctx.asm.loadHeapKind(kindReg, objectReg);
    const arrayKind = ctx.asm.temp();
    ctx.asm.movImm(arrayKind, HeapKind.Array);
    const isArray = ctx.asm.temp();
    ctx.asm.cmp(isArray, kindReg, arrayKind, "strictEq");
    // A string's only property here is its length (`v.length` when v's type is
    // a union of string and an object type reaches this helper).
    const stringPropertyLabel = `.L_rtcore_get_property_string_${ctx.labelCounter++}`;
    ctx.asm.movImm(arrayKind, HeapKind.String);
    const isString = ctx.asm.temp();
    ctx.asm.cmp(isString, kindReg, arrayKind, "strictEq");
    ctx.asm.jumpIfNonZero(isString, stringPropertyLabel);
    ctx.asm.releaseTemp(isString);
    ctx.asm.releaseTemp(arrayKind);
    ctx.asm.releaseTemp(kindReg);
    ctx.asm.jumpIfNonZero(isArray, arrayLabel);
    ctx.asm.releaseTemp(isArray);
    ctx.asm.jump(notArrayLabel);

    ctx.asm.emitLabel(stringPropertyLabel);
    {
      const stringLengthHit = `${stringPropertyLabel}_length`;
      const key = ctx.asm.temp();
      ctx.asm.loadFromReg(key, ctx.asm.frameReg, -16);
      const keyIsInt = ctx.asm.temp();
      ctx.asm.isIntValue(keyIsInt, key);
      ctx.asm.jumpIfNonZero(keyIsInt, nullLabel);
      ctx.asm.releaseTemp(keyIsInt);
      const lengthKey = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(lengthKey, lengthLabel);
      ctx.asm.mov(ctx.asm.arg(0), key);
      ctx.asm.mov(ctx.asm.arg(1), lengthKey);
      ctx.asm.call("strcmp");
      ctx.asm.jumpIfZero(ctx.asm.returnReg, stringLengthHit);
      ctx.asm.releaseTemp(lengthKey);
      ctx.asm.releaseTemp(key);
      ctx.asm.jump(nullLabel);
      ctx.asm.emitLabel(stringLengthHit);
      const text = ctx.asm.temp();
      ctx.asm.loadFromReg(text, ctx.asm.frameReg, -8);
      ctx.asm.loadStringLength(ctx.asm.returnReg, text);
      ctx.asm.releaseTemp(text);
      ctx.asm.jump(doneLabel);
    }

    ctx.asm.emitLabel(arrayLabel);
    const keyReg = ctx.asm.temp();
    ctx.asm.loadFromReg(keyReg, ctx.asm.frameReg, -16);
    const keyIsInt = ctx.asm.temp();
    ctx.asm.isIntValue(keyIsInt, keyReg);
    ctx.asm.jumpIfNonZero(keyIsInt, arrayIndexHit);
    ctx.asm.releaseTemp(keyIsInt);
    const lengthPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(lengthPtr, lengthLabel);
    ctx.asm.mov(ctx.asm.arg(0), keyReg);
    ctx.asm.mov(ctx.asm.arg(1), lengthPtr);
    ctx.asm.call("strcmp");
    // Test the call result before any allocation can hand out returnReg again.
    ctx.asm.jumpIfZero(ctx.asm.returnReg, arrayLengthHit);
    ctx.asm.releaseTemp(lengthPtr);
    ctx.asm.releaseTemp(keyReg);
    ctx.asm.jump(notArrayLabel);

    ctx.asm.emitLabel(arrayIndexHit);
    const objectForArrayIndex = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectForArrayIndex, ctx.asm.frameReg, -8);
    const rawIndex = ctx.asm.allocVarReg();
    ctx.asm.unboxIntValue(rawIndex, keyReg);
    const zeroIndex = ctx.asm.temp();
    ctx.asm.movImm(zeroIndex, 0);
    const negativeIndex = ctx.asm.temp();
    ctx.asm.cmp(negativeIndex, rawIndex, zeroIndex, "lt");
    ctx.asm.jumpIfNonZero(negativeIndex, nullLabel);
    ctx.asm.releaseTemp(negativeIndex);
    ctx.asm.releaseTemp(zeroIndex);
    const arraySize = ctx.asm.temp();
    const outOfBoundsIndex = ctx.asm.temp();
    ctx.asm.loadHeapSize(arraySize, objectForArrayIndex);
    ctx.asm.cmp(outOfBoundsIndex, rawIndex, arraySize, "ge");
    ctx.asm.jumpIfNonZero(outOfBoundsIndex, nullLabel);
    ctx.asm.loadArrayElemDyn(ctx.asm.returnReg, objectForArrayIndex, rawIndex);
    ctx.asm.releaseTemp(outOfBoundsIndex);
    ctx.asm.releaseTemp(arraySize);
    ctx.asm.releaseTemp(rawIndex);
    ctx.asm.releaseTemp(keyReg);
    ctx.asm.jump(doneLabel);

    ctx.asm.emitLabel(arrayLengthHit);
    const objectForSize = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectForSize, ctx.asm.frameReg, -8);
    const rawLen = ctx.asm.temp();
    ctx.asm.loadHeapSize(rawLen, objectForSize);
    ctx.asm.boxIntValue(ctx.asm.returnReg, rawLen);
    ctx.asm.releaseTemp(rawLen);
    ctx.asm.jump(doneLabel);

    ctx.asm.emitLabel(notArrayLabel);
    const indexReg = ctx.asm.temp();
    ctx.asm.movImm(indexReg, 0);
    ctx.asm.storeToReg(ctx.asm.frameReg, -24, indexReg);
    ctx.asm.releaseTemp(indexReg);

    // F3 v5: inline cache monomórfico (shapePtr, keyPtr) → índice de shape-key.
    //
    // Por que as v1-v4 SIGSEGVavam (causa-raiz, doc 08 fase A/B): NÃO era o
    // loadGlobalAddress(BSS) (repro dedicado passou limpo no device) nem o GC
    // varrendo a tabela. Era o POOL DE TEMPS do asm builder. `releaseTemp` só
    // devolve o topo LIFO, então releases fora de ordem vazam slots; quando
    // get_property é emitido o pool já está no limite (o scratch interno de
    // storeMem/writeStdoutFromPtr dos helpers anteriores nunca é devolvido), e
    // toda alocação nova recebe de volta um registrador AINDA VIVO. Os temps do
    // IC clobberavam o ponteiro da entry e o store caía dentro de um objeto
    // vivo do heap → memcpy-null no grow de array packed. A matriz (executáveis
    // sem GC, programas pequenos, pool não saturado) é cega a isso.
    //
    // Consequência de projeto AQUI: este bloco não pede NENHUM temp ao pool.
    // Usa exclusivamente arg-regs (caller-saved, comprovadamente mortos neste
    // ponto: os argumentos já foram salvos em frame[-8]/[-16] na entrada e o IC
    // não faz chamadas) e mantém todo estado durável em frame slots. Além
    // disso, nada fica vivo em registrador ATRAVÉS de um helper do builder que
    // possa alocar scratch (loadShapeKeyPtrDyn) — cada passo recarrega do
    // frame. Assim a fase global de alocação fica byte-idêntica à de antes.
    //
    // Entry de 32B: +0 shapePtr, +8 keyPtr DA SHAPE (literal estático imortal —
    // anti-ABA), +16 índice cru, +24 padding. O mapeamento chave→slot de uma
    // shape é imutável; o descritor próprio de um objeto morre com ele, e a
    // tabela é zerada antes de o endereço voltar a ser usado (expando.ts).
    // GC-safe: só ponteiros estáticos (.data/.rodata) + ints pequenos, que o
    // scan conservador de roots ignora por estarem fora do range do heap.
    if (emitGetpropIc) {
      if (!expandoEnabled) ctx.asm.addBss(GETPROP_IC_TABLE_LABEL, GETPROP_IC_TABLE_BYTES);
      const a0 = ctx.asm.arg(0);
      const a1 = ctx.asm.arg(1);
      const a2 = ctx.asm.arg(2);
      const a3 = ctx.asm.arg(3);
      // a0 = shape do objeto, a1 = chave requisitada
      ctx.asm.loadFromReg(a0, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapShape(a0, a0);
      ctx.asm.loadFromReg(a1, ctx.asm.frameReg, -16);
      // a2 = endereço da entry
      emitPropertyEntryAddress(ctx, a2, a0, a1, a3);
      ctx.asm.storeToReg(ctx.asm.frameReg, -32, a2);
      // miss se entry.shape !== shape ou entry.key !== chave
      ctx.asm.loadFromReg(a3, a2, 0);
      ctx.asm.cmp(a3, a3, a0, "strictNe");
      ctx.asm.jumpIfNonZero(a3, loopLabel);
      ctx.asm.loadFromReg(a3, a2, 8);
      ctx.asm.cmp(a3, a3, a1, "strictNe");
      ctx.asm.jumpIfNonZero(a3, loopLabel);
      // hit: publica o índice memoizado e pula direto para o load do slot
      ctx.asm.loadFromReg(a3, a2, 16);
      ctx.asm.storeToReg(ctx.asm.frameReg, -24, a3);
      ctx.asm.jump(icLoadLabel);
    }

    ctx.asm.emitLabel(loopLabel);
    const objectForLoop = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectForLoop, ctx.asm.frameReg, -8);
    const shapeReg = ctx.asm.allocVarReg();
    ctx.asm.loadHeapShape(shapeReg, objectForLoop);
    const zeroShape = ctx.asm.temp();
    ctx.asm.movImm(zeroShape, 0);
    const shapeIsNull = ctx.asm.temp();
    ctx.asm.cmp(shapeIsNull, shapeReg, zeroShape, "strictEq");
    ctx.asm.jumpIfNonZero(shapeIsNull, nullLabel);
    ctx.asm.releaseTemp(shapeIsNull);
    ctx.asm.releaseTemp(zeroShape);
    const countReg = ctx.asm.temp();
    ctx.asm.loadFromReg(countReg, shapeReg, 0);
    const indexForLoop = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(indexForLoop, ctx.asm.frameReg, -24);
    const exhausted = ctx.asm.temp();
    ctx.asm.cmp(exhausted, indexForLoop, countReg, "ge");
    const readsAccessors = ctx.functionNames.has(ACCESSOR_RUNTIME.pair);
    const missingLabel = cachesAbsence ? exhaustedLabel : nullLabel;
    ctx.asm.jumpIfNonZero(exhausted, readsAccessors ? accessorLabel : missingLabel);
    ctx.asm.releaseTemp(exhausted);
    ctx.asm.releaseTemp(countReg);

    const keyPtr = ctx.asm.temp();
    ctx.asm.loadShapeKeyPtrDyn(keyPtr, shapeReg, indexForLoop);
    const savedKey = ctx.asm.temp();
    ctx.asm.loadFromReg(savedKey, ctx.asm.frameReg, -16);
    // Fast path: property names are interned string constants (addData dedups
    // identical .asciz; string-literal values carry that address directly), so the
    // object's shape key and the requested key share a data pointer when they are
    // the same name. Equal pointer ⟹ equal string — branch straight to the match
    // handler and skip the strcmp character walk (the dominant render cost). Every
    // fast-path temp is freed before the strcmp call, so the call sees no extra
    // register pressure (avoids the temp-pool exhaustion that recycles registers).
    // Unequal pointers fall back to strcmp (identical result for non-interned keys).
    const keyPtrEq = ctx.asm.temp();
    ctx.asm.cmp(keyPtrEq, keyPtr, savedKey, "strictEq");
    ctx.asm.jumpIfNonZero(keyPtrEq, hitLabel);
    ctx.asm.releaseTemp(keyPtrEq);
    ctx.asm.mov(ctx.asm.arg(0), keyPtr);
    ctx.asm.mov(ctx.asm.arg(1), savedKey);
    ctx.asm.releaseTemp(savedKey);
    ctx.asm.releaseTemp(keyPtr);
    ctx.asm.call("strcmp");
    // Test the call result before any allocation can hand out returnReg again.
    ctx.asm.jumpIfZero(ctx.asm.returnReg, hitLabel);

    const indexForUpdate = ctx.asm.temp();
    ctx.asm.loadFromReg(indexForUpdate, ctx.asm.frameReg, -24);
    const oneReg = ctx.asm.temp();
    ctx.asm.movImm(oneReg, 1);
    ctx.asm.add(indexForUpdate, indexForUpdate, oneReg);
    ctx.asm.storeToReg(ctx.asm.frameReg, -24, indexForUpdate);
    ctx.asm.releaseTemp(oneReg);
    ctx.asm.releaseTemp(indexForUpdate);
    ctx.asm.jump(loopLabel);

    ctx.asm.emitLabel(hitLabel);
    // F3 v5: refresh da entry no hit do SCAN (o hit do IC já pulou para
    // icLoadLabel e não re-grava). Guarda o keyPtr DA SHAPE (sempre um literal
    // estático imortal — nunca um ponteiro de heap, logo imune a ABA de string
    // liberada/reusada pelo GC). Escrito em duas etapas justamente porque
    // loadShapeKeyPtrDyn aloca scratch interno do pool: na primeira nada nosso
    // está vivo em registrador além do que ela recebe, e o resultado vai para
    // frame[-40]; na segunda tudo é recarregado do frame. Só arg-regs.
    if (emitGetpropIc) {
      const b0 = ctx.asm.arg(0);
      const b1 = ctx.asm.arg(1);
      const b2 = ctx.asm.arg(2);
      // etapa 1: keyPtr da shape -> frame[-40]
      ctx.asm.loadFromReg(b0, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapShape(b0, b0);
      ctx.asm.loadFromReg(b1, ctx.asm.frameReg, -24);
      ctx.asm.loadShapeKeyPtrDyn(b2, b0, b1);
      ctx.asm.storeToReg(ctx.asm.frameReg, -40, b2);
      // etapa 2: grava a entry recarregando tudo do frame
      ctx.asm.loadFromReg(b0, ctx.asm.frameReg, -32);
      ctx.asm.loadFromReg(b1, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapShape(b1, b1);
      ctx.asm.storeToReg(b0, 0, b1);
      ctx.asm.loadFromReg(b1, ctx.asm.frameReg, -40);
      ctx.asm.storeToReg(b0, 8, b1);
      ctx.asm.loadFromReg(b1, ctx.asm.frameReg, -24);
      ctx.asm.storeToReg(b0, 16, b1);
    }
    ctx.asm.emitLabel(icLoadLabel);
    if (expandoEnabled) {
      // A key added after creation (index >= the header's slot count) lives in
      // the external values of the object's own descriptor (shape - word).
      // Arg-regs and frame slots only, like the inline cache above.
      const inlineLoadLabel = `.L_rtcore_get_property_inline_${helperId}`;
      const e0 = ctx.asm.arg(0);
      const e1 = ctx.asm.arg(1);
      const e2 = ctx.asm.arg(2);
      const e3 = ctx.asm.arg(3);
      ctx.asm.loadFromReg(e0, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapSize(e1, e0);
      ctx.asm.loadFromReg(e2, ctx.asm.frameReg, -24);
      ctx.asm.cmp(e3, e2, e1, "lt");
      ctx.asm.jumpIfNonZero(e3, inlineLoadLabel);
      ctx.asm.sub(e2, e2, e1);
      ctx.asm.loadHeapShape(e0, e0);
      ctx.asm.loadFromReg(e0, e0, -ctx.asm.wordSize);
      ctx.asm.shlImm(e2, e2, ctx.asm.wordSize === 8 ? 3 : 2);
      ctx.asm.add(e0, e0, e2);
      ctx.asm.loadFromReg(ctx.asm.returnReg, e0, 0);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(inlineLoadLabel);
    }
    const objectForHit = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectForHit, ctx.asm.frameReg, -8);
    const indexForHit = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(indexForHit, ctx.asm.frameReg, -24);
    const presenceWords = ctx.asm.temp();
    const adjustedIndex = ctx.asm.temp();
    ctx.asm.loadFromReg(presenceWords, objectForHit, 8);
    ctx.asm.add(adjustedIndex, indexForHit, presenceWords);
    ctx.asm.loadHeapSlotDyn(ctx.asm.returnReg, objectForHit, adjustedIndex);
    ctx.asm.releaseTemp(adjustedIndex);
    ctx.asm.releaseTemp(presenceWords);
    ctx.asm.jump(doneLabel);

    if (readsAccessors) {
      ctx.asm.emitLabel(accessorLabel);
      emitFindAccessor(ctx, "get", missingLabel);
      ctx.asm.call(ACCESSOR_RUNTIME.get);
      ctx.asm.jump(doneLabel);
    }

    if (cachesAbsence) {
      // The name is not in the shape. Both are remembered (index -1) only when they
      // are constants of the program: an object's own shape can still gain the key,
      // and the address of a string in the heap can come back with another text.
      ctx.asm.emitLabel(exhaustedLabel);
      const constant = ctx.asm.constantData();
      const entry = ctx.asm.arg(0), value = ctx.asm.arg(1), limit = ctx.asm.arg(2), test = ctx.asm.arg(3);
      const between = (start: string): void => {
        ctx.asm.loadGlobalAddress(limit, start);
        ctx.asm.cmp(test, value, limit, "lt");
        ctx.asm.jumpIfNonZero(test, nullLabel);
        ctx.asm.loadGlobalAddress(limit, constant.end);
        ctx.asm.cmp(test, value, limit, "ge");
        ctx.asm.jumpIfNonZero(test, nullLabel);
      };
      ctx.asm.loadFromReg(value, ctx.asm.frameReg, -16);
      between(constant.strings);
      ctx.asm.loadFromReg(value, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapShape(value, value);
      between(constant.start);
      ctx.asm.loadFromReg(entry, ctx.asm.frameReg, -32);
      ctx.asm.storeToReg(entry, 0, value);
      ctx.asm.loadFromReg(value, ctx.asm.frameReg, -16);
      ctx.asm.storeToReg(entry, 8, value);
      ctx.asm.movImm(value, -1);
      ctx.asm.storeToReg(entry, 16, value);
    }

    ctx.asm.emitLabel(nullLabel);
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.leaveFrame();
    ctx.asm.ret();

    const setHelperId = ctx.labelCounter++;
    const setLoopLabel = `.L_rtcore_set_property_loop_${setHelperId}`;
    const setHitLabel = `.L_rtcore_set_property_hit_${setHelperId}`;
    const setDoneLabel = `.L_rtcore_set_property_done_${setHelperId}`;
    const setNullLabel = `.L_rtcore_set_property_null_${setHelperId}`;
    const setAddLabel = `.L_rtcore_set_property_add_${setHelperId}`;
    const setAccessorLabel = `.L_rtcore_set_property_accessor_${setHelperId}`;
    const noSetterLabel = `.L_rtcore_set_property_no_setter_${setHelperId}`;
    const setMissingLabel = expandoEnabled ? setAddLabel : setNullLabel;

    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.setProperty);
    if (cachesAbsence) emitPropertyProbe(ctx, "write", null);
    ctx.asm.emitLabel(setFramedLabel);
    ctx.asm.enterFrame(40);
    ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));
    ctx.asm.storeToReg(ctx.asm.frameReg, -16, ctx.asm.arg(1));
    ctx.asm.storeToReg(ctx.asm.frameReg, -24, ctx.asm.arg(2));
    const setObjectReg = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setObjectReg, ctx.asm.frameReg, -8);
    const setIsRef = ctx.asm.temp();
    ctx.asm.isRefValue(setIsRef, setObjectReg);
    const setZeroReg = ctx.asm.temp();
    ctx.asm.movImm(setZeroReg, 0);
    const setObjectIsNotRef = ctx.asm.temp();
    ctx.asm.cmp(setObjectIsNotRef, setIsRef, setZeroReg, "strictEq");
    ctx.asm.jumpIfNonZero(setObjectIsNotRef, setNullLabel);
    ctx.asm.releaseTemp(setObjectIsNotRef);
    ctx.asm.releaseTemp(setZeroReg);
    ctx.asm.releaseTemp(setIsRef);

    // ARRAY WRITE — a assimetria que fazia `arr[i] = v` ser um NO-OP SILENCIOSO.
    //
    // ntsc_get_property sempre teve o caminho de array (testa HeapKind.Array,
    // valida o indice e usa loadArrayElemDyn), mas set_property so percorria as
    // shape-keys do objeto: um Array nao tem shape-keys, o loop nunca achava a
    // chave e a escrita caia em setNullLabel, que retorna sem fazer nada. Efeito:
    // toda escrita indexada em array crescido por push era descartada em
    // silencio (arrays LITERAIS funcionavam porque o emitter resolve o slot
    // estaticamente e nem chega aqui). Era o bug conhecido
    // "reassign de elemento de array push() e no-op" — e o que forcou a remocao
    // da materializacao da translacao retida de scroll no bridge Android.
    //
    // Escreve so quando a chave e um INT dentro dos limites; fora disso segue
    // para o caminho de shape-key (um array com propriedade nomeada continua
    // valendo). Usa arg-regs e frame slots, sem pedir temps ao pool, pela mesma
    // razao do inline cache de get_property (ver a nota em notArrayLabel).
    const setArrayLabel = `.L_rtcore_set_property_array_${setHelperId}`;
    const setArrayStoreLabel = `.L_rtcore_set_property_array_store_${setHelperId}`;
    const setNotArrayLabel = `.L_rtcore_set_property_not_array_${setHelperId}`;
    const setArrayGrowLabel = `.L_rtcore_set_property_array_grow_${setHelperId}`;
    const setArrayFillLabel = `.L_rtcore_set_property_array_fill_${setHelperId}`;
    const setArrayFillLoopLabel = `.L_rtcore_set_property_array_fill_loop_${setHelperId}`;
    const setArrayFillDoneLabel = `.L_rtcore_set_property_array_fill_done_${setHelperId}`;
    const sa0 = ctx.asm.arg(0);
    const sa1 = ctx.asm.arg(1);
    const sa2 = ctx.asm.arg(2);
    ctx.asm.loadFromReg(sa0, ctx.asm.frameReg, -8);
    ctx.asm.loadHeapKind(sa1, sa0);
    ctx.asm.movImm(sa2, HeapKind.Array);
    ctx.asm.cmp(sa1, sa1, sa2, "strictEq");
    ctx.asm.jumpIfNonZero(sa1, setArrayLabel);
    ctx.asm.jump(setNotArrayLabel);

    ctx.asm.emitLabel(setArrayLabel);
    ctx.asm.loadFromReg(sa1, ctx.asm.frameReg, -16);
    ctx.asm.isIntValue(sa2, sa1);
    ctx.asm.jumpIfNonZero(sa2, setArrayStoreLabel);
    ctx.asm.jump(setNotArrayLabel);

    ctx.asm.emitLabel(setArrayStoreLabel);
    // sa1 = chave (tagged int) -> indice cru; bounds check contra o tamanho.
    ctx.asm.unboxIntValue(sa1, sa1);
    ctx.asm.movImm(sa2, 0);
    ctx.asm.cmp(sa2, sa1, sa2, "lt");
    ctx.asm.jumpIfNonZero(sa2, setNullLabel);
    ctx.asm.loadFromReg(sa0, ctx.asm.frameReg, -8);
    ctx.asm.loadHeapSize(sa2, sa0);
    ctx.asm.cmp(sa2, sa1, sa2, "ge");
    ctx.asm.jumpIfNonZero(sa2, setArrayGrowLabel);
    ctx.asm.loadFromReg(sa2, ctx.asm.frameReg, -24);
    ctx.asm.storeArrayElemDyn(sa0, sa1, sa2);
    ctx.asm.jump(setDoneLabel);

    // ARRAY WRITE PAST THE END (KNOWN_ISSUES §207): JavaScript grows the array
    // to index + 1, the holes reading undefined. This was a SILENT NO-OP
    // (`const a: T[] = []; a[0] = x` left a empty). As emitNativeArrayPush: ntsc_array_grow
    // when the capacity is short, the holes filled with undefined, then the
    // element and the size. Only arg registers and the frame slot -32 (index)
    // are used, as in the rest of this helper.
    // An index of 2^28 or more (2 GiB of slots) stays the old no-op.
    ctx.asm.emitLabel(setArrayGrowLabel);
    ctx.asm.storeToReg(ctx.asm.frameReg, -32, sa1);
    ctx.asm.movImm(sa2, 0x10000000);
    ctx.asm.cmp(sa2, sa1, sa2, "ge");
    ctx.asm.jumpIfNonZero(sa2, setNullLabel);
    ctx.asm.addImm(sa1, sa1, 1);
    ctx.asm.loadArrayCapacity(sa2, sa0);
    ctx.asm.cmp(sa2, sa1, sa2, "le");
    ctx.asm.jumpIfNonZero(sa2, setArrayFillLabel);
    ctx.runtimeArrayGrowUsed = true;
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.arrayGrow);
    ctx.asm.emitLabel(setArrayFillLabel);
    // for (i = size; i < index; i++) arr[i] = undefined
    ctx.asm.loadFromReg(sa0, ctx.asm.frameReg, -8);
    ctx.asm.loadHeapSize(sa1, sa0);
    ctx.asm.emitLabel(setArrayFillLoopLabel);
    ctx.asm.loadFromReg(sa2, ctx.asm.frameReg, -32);
    ctx.asm.cmp(sa2, sa1, sa2, "ge");
    ctx.asm.jumpIfNonZero(sa2, setArrayFillDoneLabel);
    ctx.asm.emitUndefinedValue(sa2);
    ctx.asm.storeArrayElemDyn(sa0, sa1, sa2);
    ctx.asm.addImm(sa1, sa1, 1);
    ctx.asm.jump(setArrayFillLoopLabel);
    ctx.asm.emitLabel(setArrayFillDoneLabel);
    ctx.asm.loadFromReg(sa1, ctx.asm.frameReg, -32);
    ctx.asm.loadFromReg(sa2, ctx.asm.frameReg, -24);
    ctx.asm.storeArrayElemDyn(sa0, sa1, sa2);
    ctx.asm.addImm(sa1, sa1, 1);
    ctx.asm.storeFieldSlot(sa0, 24, sa1);
    ctx.asm.jump(setDoneLabel);

    ctx.asm.emitLabel(setNotArrayLabel);
    // GUARD DE CHAVE-INT (mina de SIGSEGV).
    //
    // O scan de shape-keys abaixo chama strcmp(shapeKeyPtr, chave) com a chave
    // CRUA vinda do argumento: quando ela nao e string, o emitter a entrega
    // TAGUEADA (ver a montagem em emitFallbackPropertyWrite/Read), e um int
    // tagueado derreferenciado como const char* mata o processo. Foi exatamente
    // isso que crashou a materializacao da translacao de scroll no Android:
    // fault addr 0x1a81 == (848 << 3) | 1, ou seja o indice 848 tagueado.
    //
    // A LEITURA ja tinha rede de protecao no emitter (shouldUseIndexFallback
    // desvia acesso computado nao-string para ntsc_get_index, que desembrulha o
    // indice e exige HeapKind.Array); a ESCRITA nao tinha nada e nao existe um
    // ntsc_set_index. Antes do caminho de array (commit 3300152) o alvo array
    // tinha shape 0 e saia antes do strcmp — por isso a mina so ficou alcancavel
    // agora, para alvos NAO-array com shape != 0 (objeto comum).
    //
    // Semantica adotada: chave inteira em objeto com shape vira NO-OP na escrita
    // e undefined na leitura — simetrico ao get_index. Diverge do JS (que criaria
    // a propriedade "848"); registrado em documentation/reference/KNOWN_ISSUES.md.
    //
    // Emissao: SOMENTE arg-regs + frame slots. Pedir temps ao pool aqui e a
    // armadilha documentada das 4 reversoes do inline cache (pool saturado
    // devolve registrador VIVO) — mesmo padrao do caminho de array acima.
    const setGuardKey = ctx.asm.arg(0);
    const setGuardFlag = ctx.asm.arg(1);
    ctx.asm.loadFromReg(setGuardKey, ctx.asm.frameReg, -16);
    ctx.asm.isIntValue(setGuardFlag, setGuardKey);
    ctx.asm.jumpIfNonZero(setGuardFlag, setNullLabel);

    const setIndex = ctx.asm.temp();
    ctx.asm.movImm(setIndex, 0);
    ctx.asm.storeToReg(ctx.asm.frameReg, -32, setIndex);
    ctx.asm.releaseTemp(setIndex);

    ctx.asm.emitLabel(setLoopLabel);
    const setObjectForLoop = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setObjectForLoop, ctx.asm.frameReg, -8);
    const setShapeReg = ctx.asm.allocVarReg();
    ctx.asm.loadHeapShape(setShapeReg, setObjectForLoop);
    const setShapeZero = ctx.asm.temp();
    ctx.asm.movImm(setShapeZero, 0);
    const setShapeNull = ctx.asm.temp();
    ctx.asm.cmp(setShapeNull, setShapeReg, setShapeZero, "strictEq");
    // A function has no shape until something is written on it.
    ctx.asm.jumpIfNonZero(setShapeNull, setMissingLabel);
    ctx.asm.releaseTemp(setShapeNull);
    ctx.asm.releaseTemp(setShapeZero);
    const setCountReg = ctx.asm.temp();
    ctx.asm.loadFromReg(setCountReg, setShapeReg, 0);
    const setLoopIndex = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setLoopIndex, ctx.asm.frameReg, -32);
    const setExhausted = ctx.asm.temp();
    ctx.asm.cmp(setExhausted, setLoopIndex, setCountReg, "ge");
    ctx.asm.jumpIfNonZero(setExhausted, readsAccessors ? setAccessorLabel : setMissingLabel);
    ctx.asm.releaseTemp(setExhausted);
    ctx.asm.releaseTemp(setCountReg);

    const setKeyPtr = ctx.asm.temp();
    ctx.asm.loadShapeKeyPtrDyn(setKeyPtr, setShapeReg, setLoopIndex);
    const setInputKey = ctx.asm.temp();
    ctx.asm.loadFromReg(setInputKey, ctx.asm.frameReg, -16);
    ctx.asm.mov(ctx.asm.arg(0), setKeyPtr);
    ctx.asm.mov(ctx.asm.arg(1), setInputKey);
    ctx.asm.call("strcmp");
    ctx.asm.releaseTemp(setInputKey);
    ctx.asm.releaseTemp(setKeyPtr);
    // Test the call result before any allocation can hand out returnReg again.
    ctx.asm.jumpIfZero(ctx.asm.returnReg, setHitLabel);

    const setNextIndex = ctx.asm.temp();
    ctx.asm.loadFromReg(setNextIndex, ctx.asm.frameReg, -32);
    const setOne = ctx.asm.temp();
    ctx.asm.movImm(setOne, 1);
    ctx.asm.add(setNextIndex, setNextIndex, setOne);
    ctx.asm.storeToReg(ctx.asm.frameReg, -32, setNextIndex);
    ctx.asm.releaseTemp(setOne);
    ctx.asm.releaseTemp(setNextIndex);
    ctx.asm.jump(setLoopLabel);

    if (readsAccessors) {
      ctx.asm.emitLabel(setAccessorLabel);
      emitFindAccessor(ctx, "set", setMissingLabel);
      const flagged = ctx.asm.arg(2);
      ctx.asm.emitUndefinedValue(flagged);
      ctx.asm.cmp(flagged, ctx.asm.arg(1), flagged, "eq");
      ctx.asm.jumpIfNonZero(flagged, noSetterLabel);
      ctx.asm.loadFromReg(ctx.asm.arg(2), ctx.asm.frameReg, -24);
      ctx.asm.call(ACCESSOR_RUNTIME.set);
      ctx.asm.jump(setDoneLabel);
      ctx.asm.emitLabel(noSetterLabel);
      callWithName(ctx, ACCESSOR_RUNTIME.name);
      ctx.asm.mov(ctx.asm.arg(0), ctx.asm.returnReg);
      ctx.asm.call(ACCESSOR_RUNTIME.noSetter);
      ctx.asm.jump(setDoneLabel);
    }

    ctx.asm.emitLabel(setHitLabel);
    if (cachesAbsence) {
      // The entry a read of the same key would write (see the refresh in get_property): argument registers only.
      const shape = ctx.asm.arg(0), index = ctx.asm.arg(1), key = ctx.asm.arg(2), entry = ctx.asm.arg(3), at = ctx.asm.arg(4);
      ctx.asm.loadFromReg(shape, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapShape(shape, shape);
      ctx.asm.loadFromReg(index, ctx.asm.frameReg, -32);
      ctx.asm.shlImm(key, index, 4);
      ctx.asm.add(key, key, shape);
      ctx.asm.loadFromReg(key, key, ctx.asm.wordSize);
      emitPropertyEntryAddress(ctx, entry, shape, key, at);
      ctx.asm.storeToReg(entry, 0, shape);
      ctx.asm.storeToReg(entry, 8, key);
      ctx.asm.storeToReg(entry, 16, index);
    }
    if (expandoEnabled) {
      const setInlineLabel = `.L_rtcore_set_property_inline_${setHelperId}`;
      const w0 = ctx.asm.arg(0);
      const w1 = ctx.asm.arg(1);
      const w2 = ctx.asm.arg(2);
      const w3 = ctx.asm.arg(3);
      ctx.asm.loadFromReg(w0, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapSize(w1, w0);
      ctx.asm.loadFromReg(w2, ctx.asm.frameReg, -32);
      ctx.asm.cmp(w3, w2, w1, "lt");
      ctx.asm.jumpIfNonZero(w3, setInlineLabel);
      ctx.asm.sub(w2, w2, w1);
      ctx.asm.loadHeapShape(w0, w0);
      ctx.asm.loadFromReg(w0, w0, -ctx.asm.wordSize);
      ctx.asm.shlImm(w2, w2, ctx.asm.wordSize === 8 ? 3 : 2);
      ctx.asm.add(w0, w0, w2);
      ctx.asm.loadFromReg(w1, ctx.asm.frameReg, -24);
      ctx.asm.storeToReg(w0, 0, w1);
      ctx.asm.jump(setDoneLabel);

      // A key the shape does not have: objects, errors and functions get it in their
      // own descriptor (the runtime returns its index), then the store above runs.
      ctx.asm.emitLabel(setAddLabel);
      const setAddCallLabel = `.L_rtcore_set_property_add_call_${setHelperId}`;
      ctx.asm.loadFromReg(w0, ctx.asm.frameReg, -8);
      ctx.asm.loadHeapKind(w1, w0);
      ctx.asm.movImm(w2, HeapKind.Object);
      ctx.asm.cmp(w3, w1, w2, "strictEq");
      ctx.asm.jumpIfNonZero(w3, setAddCallLabel);
      ctx.asm.movImm(w2, HeapKind.Error);
      ctx.asm.cmp(w3, w1, w2, "strictEq");
      ctx.asm.jumpIfNonZero(w3, setAddCallLabel);
      ctx.asm.movImm(w2, HeapKind.Function);
      ctx.asm.cmp(w3, w1, w2, "strictEq");
      ctx.asm.jumpIfNonZero(w3, setAddCallLabel);
      ctx.asm.jump(setNullLabel);
      ctx.asm.emitLabel(setAddCallLabel);
      ctx.asm.loadFromReg(w0, ctx.asm.frameReg, -8);
      ctx.asm.boxIntValue(w0, w0);
      ctx.asm.loadFromReg(w1, ctx.asm.frameReg, -16);
      ctx.asm.boxIntValue(w1, w1);
      ctx.asm.call(OBJECT_ADD_KEY_RUNTIME);
      ctx.asm.unboxIntValue(ctx.asm.returnReg, ctx.asm.returnReg);
      ctx.asm.storeToReg(ctx.asm.frameReg, -32, ctx.asm.returnReg);
      ctx.asm.jump(setHitLabel);
      ctx.asm.emitLabel(setInlineLabel);
    }
    const setObjectForHit = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setObjectForHit, ctx.asm.frameReg, -8);
    const setIndexForHit = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setIndexForHit, ctx.asm.frameReg, -32);
    const setPresenceWords = ctx.asm.temp();
    const setAdjustedIndex = ctx.asm.temp();
    ctx.asm.loadFromReg(setPresenceWords, setObjectForHit, 8);
    ctx.asm.add(setAdjustedIndex, setIndexForHit, setPresenceWords);
    const setValueReg = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(setValueReg, ctx.asm.frameReg, -24);
    ctx.asm.storeHeapSlotDyn(setObjectForHit, setAdjustedIndex, setValueReg);
    ctx.asm.releaseTemp(setValueReg);
    ctx.asm.releaseTemp(setAdjustedIndex);
    ctx.asm.releaseTemp(setPresenceWords);
    // An optional field of a typed layout has a presence bit: writing the key
    // by name makes it present, as a write of the field does (otherwise
    // `o.b`, `"b" in o` and the key list still see it absent). The descriptor
    // is [count][(keyPtr, keyObject) x count][presence table or 0] and the
    // table is (wordOffset, bit) per key, -1 without a bit. Arg-regs and frame
    // slots only, like the paths above.
    const setPresenceSkipLabel = `.L_rtcore_set_property_presence_skip_${setHelperId}`;
    const pr0 = ctx.asm.arg(0);
    const pr1 = ctx.asm.arg(1);
    const pr2 = ctx.asm.arg(2);
    const pr3 = ctx.asm.arg(3);
    const entryShift = ctx.asm.wordSize === 8 ? 4 : 3;
    ctx.asm.loadFromReg(pr0, ctx.asm.frameReg, -8);
    ctx.asm.loadHeapShape(pr1, pr0);
    ctx.asm.loadFromReg(pr2, pr1, 0);
    ctx.asm.shlImm(pr2, pr2, entryShift);
    ctx.asm.add(pr1, pr1, pr2);
    ctx.asm.loadFromReg(pr1, pr1, ctx.asm.wordSize);
    ctx.asm.movImm(pr3, 0);
    ctx.asm.cmp(pr3, pr1, pr3, "strictEq");
    ctx.asm.jumpIfNonZero(pr3, setPresenceSkipLabel);
    ctx.asm.loadFromReg(pr2, ctx.asm.frameReg, -32);
    ctx.asm.shlImm(pr2, pr2, entryShift);
    ctx.asm.add(pr1, pr1, pr2);
    ctx.asm.loadFromReg(pr2, pr1, 0);
    ctx.asm.movImm(pr3, -1);
    ctx.asm.cmp(pr3, pr2, pr3, "strictEq");
    ctx.asm.jumpIfNonZero(pr3, setPresenceSkipLabel);
    ctx.asm.loadFromReg(pr1, pr1, ctx.asm.wordSize);
    ctx.asm.add(pr0, pr0, pr2);
    ctx.asm.movImm(pr2, 1);
    ctx.asm.shl(pr2, pr2, pr1);
    ctx.asm.loadFromReg(pr3, pr0, 0);
    ctx.asm.or(pr3, pr3, pr2);
    ctx.asm.storeToReg(pr0, 0, pr3);
    ctx.asm.emitLabel(setPresenceSkipLabel);
    ctx.asm.jump(setDoneLabel);

    ctx.asm.emitLabel(setNullLabel);
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.jump(setDoneLabel);

    ctx.asm.emitLabel(setDoneLabel);
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.leaveFrame();
    ctx.asm.ret();
  }

  if (needsIndexReadHelper(ctx.runtimeCapabilities.dynamic)) {
    const helperId = ctx.labelCounter++;
    const nullLabel = `.L_rtcore_get_index_null_${helperId}`;
    const doneLabel = `.L_rtcore_get_index_done_${helperId}`;
    const arrayLabel = `.L_rtcore_get_index_array_${helperId}`;

    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.getIndex);
    ctx.asm.enterFrame(16);
    ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));
    ctx.asm.storeToReg(ctx.asm.frameReg, -16, ctx.asm.arg(1));
    const objectReg = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectReg, ctx.asm.frameReg, -8);
    const isRef = ctx.asm.temp();
    ctx.asm.isRefValue(isRef, objectReg);
    const zeroReg = ctx.asm.temp();
    ctx.asm.movImm(zeroReg, 0);
    const objectIsNotRef = ctx.asm.temp();
    ctx.asm.cmp(objectIsNotRef, isRef, zeroReg, "strictEq");
    ctx.asm.jumpIfNonZero(objectIsNotRef, nullLabel);
    ctx.asm.releaseTemp(objectIsNotRef);
    ctx.asm.releaseTemp(zeroReg);
    ctx.asm.releaseTemp(isRef);

    const kindReg = ctx.asm.temp();
    const arrayKind = ctx.asm.temp();
    const isArray = ctx.asm.temp();
    ctx.asm.loadHeapKind(kindReg, objectReg);
    ctx.asm.movImm(arrayKind, HeapKind.Array);
    ctx.asm.cmp(isArray, kindReg, arrayKind, "strictEq");
    ctx.asm.releaseTemp(arrayKind);
    ctx.asm.releaseTemp(kindReg);
    ctx.asm.jumpIfNonZero(isArray, arrayLabel);
    ctx.asm.releaseTemp(isArray);
    ctx.asm.jump(nullLabel);

    ctx.asm.emitLabel(arrayLabel);
    const objectForArray = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(objectForArray, ctx.asm.frameReg, -8);
    const indexReg = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(indexReg, ctx.asm.frameReg, -16);
    const zeroIndex = ctx.asm.temp();
    ctx.asm.movImm(zeroIndex, 0);
    const negative = ctx.asm.temp();
    ctx.asm.cmp(negative, indexReg, zeroIndex, "lt");
    ctx.asm.jumpIfNonZero(negative, nullLabel);
    ctx.asm.releaseTemp(negative);
    ctx.asm.releaseTemp(zeroIndex);
    const sizeReg = ctx.asm.temp();
    const outOfBounds = ctx.asm.temp();
    ctx.asm.loadHeapSize(sizeReg, objectForArray);
    ctx.asm.cmp(outOfBounds, indexReg, sizeReg, "ge");
    ctx.asm.jumpIfNonZero(outOfBounds, nullLabel);
    ctx.asm.loadArrayElemDyn(ctx.asm.returnReg, objectForArray, indexReg);
    ctx.asm.releaseTemp(outOfBounds);
    ctx.asm.releaseTemp(sizeReg);
    ctx.asm.jump(doneLabel);

    ctx.asm.emitLabel(nullLabel);
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.leaveFrame();
    ctx.asm.ret();
  }

  if (needsHeapCoreRuntime(ctx.runtimeCapabilities.dynamic)) {
    // Invariant: a call of a non-function never returns. arg0 is the message
    // (a static string Value) when the program has try/throw: the helper then
    // throws a TypeError to the innermost handler (none live: uncaught trap,
    // exit 1). Without try/throw there is no handler to find: abort, exit 1.
    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.trapNotFunction);
    ctx.asm.enterFrame(16);
    if (ctx.currentJmpBufBssAdded) {
      ctx.asm.storeToReg(ctx.asm.frameReg, -8, ctx.asm.arg(0));
      const error = emitErrorObject(ctx, "TypeError", (reg) => {
        const messageReg = ctx.asm.temp();
        ctx.asm.loadFromReg(messageReg, ctx.asm.frameReg, -8);
        ctx.asm.storeHeapSlot(reg, 0, messageReg);
        ctx.asm.releaseTemp(messageReg);
      });
      ctx.asm.storeMem("_ntsc_exception_value", error);
      emitRaiseStoredException(ctx);
    } else {
      const text = "TypeError: value is not a function\n";
      const messageLabel = ctx.asm.addData(text);
      ctx.asm.movImm(ctx.asm.arg(0), 2);
      ctx.asm.loadGlobalAddress(ctx.asm.arg(1), messageLabel);
      ctx.asm.movImm(ctx.asm.arg(2), text.length);
      ctx.asm.call("write");
      ctx.asm.movImm(ctx.asm.arg(0), 1);
      ctx.asm.call("exit");
    }
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.leaveFrame();
    ctx.asm.ret();

    // The same for the size of a list that is not there (absent-list.ts).
    ctx.asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.trapAbsentList);
    ctx.asm.enterFrame(16);
    const absentText = "Cannot read properties of null or undefined (reading 'length')";
    if (ctx.currentJmpBufBssAdded) {
      const error = emitErrorObject(ctx, "TypeError", (reg) => {
        const messageReg = emitStaticStringValue(ctx, absentText);
        ctx.asm.storeHeapSlot(reg, 0, messageReg);
        ctx.asm.releaseTemp(messageReg);
      });
      ctx.asm.storeMem("_ntsc_exception_value", error);
      emitRaiseStoredException(ctx);
    } else {
      const said = `TypeError: ${absentText}\n`;
      ctx.asm.movImm(ctx.asm.arg(0), 2);
      ctx.asm.loadGlobalAddress(ctx.asm.arg(1), ctx.asm.addData(said));
      ctx.asm.movImm(ctx.asm.arg(2), said.length);
      ctx.asm.call("write");
      ctx.asm.movImm(ctx.asm.arg(0), 1);
      ctx.asm.call("exit");
    }
    ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
    ctx.asm.leaveFrame();
    ctx.asm.ret();
  }
}
