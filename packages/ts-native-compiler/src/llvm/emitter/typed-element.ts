/**
 * Element access of the typed array globals at the place of the program that writes it.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 *
 * - `a[i]` and `a[i] = v` of an integer array (64-bit targets): the guard, the bounds check and the sized load or
 *   store, in argument registers only. Anything the guard does not prove (another kind of object, an index or a
 *   value that is not an integer word) takes the call the lowering wrote, as before.
 * - `a[i] op= v` and `a[i]++` of any typed array: the object and the index evaluated once, then the element read,
 *   the value evaluated and the element written, in the order of JavaScript.
 */
import type { IRBinary, IRNode, TypedElementKind } from "../../ir/nodes.ts";
import { isLogicalCode, logicalNode, operationNode } from "../../ir/operation.ts";
import { HeapKind } from "../../runtime/core-types.ts";
import type { EmitterContext, Symtab } from "./context.ts";
import { allocFrameSlot, storeSlot } from "./slots.ts";

type CallNode = Extract<IRNode, { kind: "Call" }>;
type ElementKind = Exclude<TypedElementKind, "any">;

interface ElementLayout {
  /** The position of the kind among the `__NTSC_TYPED_*` of the runtime. */
  readonly tag: number;
  readonly bytes: 1 | 2 | 4;
  readonly signed: boolean;
}

const LAYOUTS: Readonly<Record<ElementKind, ElementLayout>> = {
  i8: { tag: 0, bytes: 1, signed: true },
  u8: { tag: 1, bytes: 1, signed: false },
  u8c: { tag: 2, bytes: 1, signed: false },
  i16: { tag: 3, bytes: 2, signed: true },
  u16: { tag: 4, bytes: 2, signed: false },
  i32: { tag: 5, bytes: 4, signed: true },
  u32: { tag: 6, bytes: 4, signed: false },
};

/** `__NTSC_TYPED_INT8` of the runtime (features/typedarray/runtime): the other kinds follow it. */
export const TYPED_KIND_BASE = 1518206976;
/**
 * The fields of `__ntsc_TypedArray` the access reads, by their position among its declared fields. A subclass
 * (`Buffer`, a class of the program) keeps them there: the fields of the base come first in an instance.
 */
export const TYPED_ARRAY_FIELDS = ["buffer", "byteOffset", "byteLength", "length", "BYTES_PER_ELEMENT", "__ntsc_kind", "__ntsc_address"] as const;

const INSTANCE_PAYLOAD = 32;
const fieldOffset = (field: (typeof TYPED_ARRAY_FIELDS)[number]): number => INSTANCE_PAYLOAD + TYPED_ARRAY_FIELDS.indexOf(field) * 8;

/** `a[i] op= v` codes of the lowering (`TYPED_ARRAY_UPDATE_OPS`). */
const UPDATE_OPS: readonly IRBinary["op"][] = ["add", "sub", "mul", "div", "mod", "band", "bor", "bxor", "shl", "shr", "ushr", "pow"];

const literal = (value: number): IRNode => ({ kind: "Literal", value });

/** Operands kept in the frame, read back by name. */
interface Staged {
  readonly symtab: Symtab;
  keep(node: IRNode): IRNode;
  hold(register: string): IRNode;
}

export function staging(ctx: EmitterContext, symtab: Symtab): Staged {
  const slots = new Map<string, string>();
  const inner: Symtab = { get: (name) => slots.get(name) ?? symtab.get(name), set: (name, slot) => { symtab.set?.(name, slot); } };
  const hold = (register: string): IRNode => {
    const name = `__ntsc_element_${ctx.labelCounter++}`, slot = allocFrameSlot(ctx);
    storeSlot(ctx, slot, register);
    ctx.asm.releaseTemp(register);
    slots.set(name, slot);
    return { kind: "Identifier", name };
  };
  return { symtab: inner, hold, keep: (node) => node.kind === "Literal" ? node : hold(ctx.emitExpr(node, inner)) };
}

/** A name or a number can be read after the others are evaluated: nothing in them can change it. */
function isPlainOperand(node: IRNode, symtab: Symtab): boolean {
  return node.kind === "Literal" || (node.kind === "Identifier" && symtab.get(node.name) != null);
}

function moveInto(ctx: EmitterContext, register: string, node: IRNode, symtab: Symtab): void {
  const value = ctx.emitExpr(node, symtab);
  ctx.asm.mov(register, value);
  ctx.asm.releaseTemp(value);
}

/**
 * Leaves in `arg(2)` the address of element `arg(1)` of the typed array `arg(0)`. Goes to `slow` when the object is
 * not a typed array of this kind or the index is not an integer word, to `outside` when the index is not one of it.
 */
function emitAddress(ctx: EmitterContext, layout: ElementLayout, slow: string, outside: string): void {
  const asm = ctx.asm, object = asm.arg(0), index = asm.arg(1), word = asm.arg(2), expected = asm.arg(3);
  const isObject = `.L_typed_object_${ctx.labelCounter++}`;
  asm.jumpIfKind(object, HeapKind.Object, isObject);
  asm.jump(slow);
  asm.emitLabel(isObject);
  asm.loadHeapSize(word, object);
  asm.jumpIfCompare(word, TYPED_ARRAY_FIELDS.length, "ult", slow);
  asm.loadFieldSlot(word, object, fieldOffset("__ntsc_kind"));
  asm.movImm(expected, TYPED_KIND_BASE + layout.tag);
  asm.boxIntValue(expected, expected);
  asm.jumpIfCompare(word, expected, "ne", slow);
  asm.loadFieldSlot(word, object, fieldOffset("length"));
  // Both are integer words, so they compare as their numbers, and a negative index is above every length.
  asm.jumpIfInts(index, word, false, slow);
  asm.jumpIfCompare(index, word, "uge", outside);
  asm.loadFieldSlot(word, object, fieldOffset("__ntsc_address"));
  asm.jumpIfInts(word, word, false, slow);
  asm.unboxIntValue(word, word);
  asm.unboxIntValue(index, index);
  if (layout.bytes > 1) asm.shlImm(index, index, layout.bytes === 2 ? 1 : 2);
  asm.add(word, word, index);
}

function emitRead(ctx: EmitterContext, node: CallNode, kind: ElementKind, symtab: Symtab): string {
  const layout = LAYOUTS[kind], id = ctx.labelCounter++;
  const slow = `.L_typed_get_slow_${id}`, outside = `.L_typed_get_outside_${id}`, done = `.L_typed_get_done_${id}`;
  let [object, index] = node.args as [IRNode, IRNode];
  let inner = symtab;
  // The slow path reads the operands again: what is not a name or a number is evaluated here, once.
  if (!isPlainOperand(object, symtab) || !isPlainOperand(index, symtab)) {
    const staged = staging(ctx, symtab);
    object = staged.keep(object);
    index = staged.keep(index);
    inner = staged.symtab;
  }
  const out = ctx.asm.temp();
  moveInto(ctx, ctx.asm.arg(0), object, inner);
  moveInto(ctx, ctx.asm.arg(1), index, inner);
  emitAddress(ctx, layout, slow, outside);
  ctx.asm.loadFromRegSized(ctx.asm.arg(3), ctx.asm.arg(2), 0, layout.bytes, layout.signed);
  ctx.asm.boxIntValue(out, ctx.asm.arg(3));
  ctx.asm.jump(done);
  ctx.asm.emitLabel(outside);
  ctx.asm.emitUndefinedValue(out);
  ctx.asm.jump(done);
  ctx.asm.emitLabel(slow);
  const called = ctx.emitExpr({ ...node, args: [object, index], typedElement: undefined }, inner);
  ctx.asm.mov(out, called);
  ctx.asm.releaseTemp(called);
  ctx.asm.emitLabel(done);
  return out;
}

function emitWrite(ctx: EmitterContext, node: CallNode, kind: ElementKind, symtab: Symtab): string {
  const layout = LAYOUTS[kind], id = ctx.labelCounter++;
  const slow = `.L_typed_set_slow_${id}`, outside = `.L_typed_set_outside_${id}`, done = `.L_typed_set_done_${id}`;
  let [object, index, value] = node.args as [IRNode, IRNode, IRNode];
  let inner = symtab;
  if (!isPlainOperand(object, symtab) || !isPlainOperand(index, symtab) || !isPlainOperand(value, symtab)) {
    const staged = staging(ctx, symtab);
    object = staged.keep(object);
    index = staged.keep(index);
    value = staged.keep(value);
    inner = staged.symtab;
  }
  const out = ctx.asm.temp();
  const stored = ctx.asm.arg(4);
  moveInto(ctx, ctx.asm.arg(0), object, inner);
  moveInto(ctx, ctx.asm.arg(1), index, inner);
  moveInto(ctx, stored, value, inner);
  ctx.asm.jumpIfInts(stored, stored, false, slow);
  // The result of the assignment is the value as given.
  ctx.asm.mov(out, stored);
  emitAddress(ctx, layout, slow, outside);
  ctx.asm.unboxIntValue(stored, stored);
  if (kind === "u8c") {
    const low = `.L_typed_set_low_${id}`, high = `.L_typed_set_high_${id}`;
    ctx.asm.jumpIfCompare(stored, 0, "ge", low);
    ctx.asm.movImm(stored, 0);
    ctx.asm.emitLabel(low);
    ctx.asm.jumpIfCompare(stored, 255, "le", high);
    ctx.asm.movImm(stored, 255);
    ctx.asm.emitLabel(high);
  }
  // The low bytes of an integer are its value modulo 2^(8 * bytes), which is what JavaScript stores.
  ctx.asm.storeToRegSized(ctx.asm.arg(2), 0, stored, layout.bytes);
  ctx.asm.emitLabel(outside);
  ctx.asm.jump(done);
  ctx.asm.emitLabel(slow);
  const called = ctx.emitExpr({ ...node, args: [object, index, value], typedElement: undefined }, inner);
  ctx.asm.mov(out, called);
  ctx.asm.releaseTemp(called);
  ctx.asm.emitLabel(done);
  return out;
}

/** `a[i] op= v` (`[a, i, code, v]`) and `a[i]++` (`[a, i, delta, prefix]`). */
function emitReadWrite(ctx: EmitterContext, node: CallNode, operation: "update" | "incdec", symtab: Symtab): string {
  const [array, key, third, fourth] = node.args as [IRNode, IRNode, IRNode, IRNode];
  const staged = staging(ctx, symtab);
  const object = staged.keep(array), index = staged.keep(key);
  const call = (name: "get" | "set", args: IRNode[]): IRNode => ({
    kind: "Call",
    callee: { kind: "Identifier", name: `__ntsc_typed_${name}`, loc: node.loc },
    args,
    typedElement: node.typedElement,
    loc: node.loc,
  });
  const read = call("get", [object, index]);
  const evaluate = (expression: IRNode): IRNode => staged.hold(ctx.emitExpr(expression, staged.symtab));
  const write = (value: IRNode): void => { ctx.asm.releaseTemp(ctx.emitExpr(call("set", [object, index, value]), staged.symtab)); };
  if (operation === "incdec") {
    // ToNumber of what was read: `undefined` outside the array is NaN.
    const old = evaluate({ kind: "Binary", op: "sub", left: read, right: literal(0), loc: node.loc });
    const next = evaluate({ kind: "Binary", op: "add", left: old, right: third, loc: node.loc });
    write(next);
    return ctx.emitExpr(fourth.kind === "BooleanLiteral" && fourth.value ? next : old, staged.symtab);
  }
  const code = third.kind === "Literal" ? third.value : -1;
  if (isLogicalCode(code)) return ctx.emitExpr(logicalNode(code, read, call("set", [object, index, fourth]), node.loc), staged.symtab);
  const op = UPDATE_OPS[code];
  if (op === undefined) throw new Error(`[emit] unknown typed element update ${code}`);
  const old = evaluate(read);
  const operand = staged.keep(fourth);
  const next = evaluate(operationNode(op, old, operand, node.loc));
  write(next);
  return ctx.emitExpr(next, staged.symtab);
}

/** The element access `node` is, emitted in place; null when it is an ordinary call. */
export function tryEmitTypedElement(ctx: EmitterContext, node: CallNode, symtab: Symtab): string | null {
  if (node.callee.kind !== "Identifier") return null;
  const name = node.callee.name;
  // `update` and `incdec` exist only here (no runtime function), so they are told by name.
  const kind = node.typedElement ?? "any";
  if (name.startsWith("__ntsc_typed_update") && node.args.length === 4 && !/_f(32|64)$/.test(name)) return emitReadWrite(ctx, node, "update", symtab);
  if (name === "__ntsc_typed_incdec") return emitReadWrite(ctx, node, "incdec", symtab);
  if (kind === "any" || ctx.rawLaneActive || ctx.asm.wordSize !== 8) return null;
  if (name === "__ntsc_typed_get") return emitRead(ctx, node, kind, symtab);
  if (name === "__ntsc_typed_set") return emitWrite(ctx, node, kind, symtab);
  return null;
}
