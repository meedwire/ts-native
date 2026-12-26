/**
 * A condition that only decides where to go: `if`, loops, `?:`, `!`, `&&` and `||` between booleans.
 *
 * It jumps where the answer is known, without making a boolean and testing it again. The whole tree of `!`, `&&` and
 * `||` becomes jumps; a comparison with a constant is one compare of words; `typeof x === "..."` looks at the tag and
 * the kind and makes no text.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { NATIVE_TS_ARRAY_INTRINSICS, NATIVE_TS_STRING_INTRINSICS } from "../../features/ts/catalog.ts";
import type { IRBinary, IRNode } from "../../ir/nodes.ts";
import { HeapKind } from "../../runtime/core-types.ts";
import { VALUE_FALSE, VALUE_NAN, VALUE_NEG_INFINITY, VALUE_NULL, VALUE_POS_INFINITY, VALUE_TRUE, VALUE_UNDEFINED } from "../../runtime/value-core.ts";
import type { EmitterContext, Symtab } from "./context.ts";
import { tryEmitNumberLaneFlag } from "./number-lane.ts";
import { emitsBoxedBoolean, emitTruthyFlag, inferStaticTruthy } from "./value-tags.ts";

const INT_ZERO = 1;
const OPPOSITE = { lt: "ge", ge: "lt", le: "gt", gt: "le" } as const;
const RELATIONAL = {
  lt: "ntsc_number_lt_runtime", le: "ntsc_number_le_runtime", gt: "ntsc_number_gt_runtime", ge: "ntsc_number_ge_runtime",
} as const;

export interface ConditionParts {
  /** Calls a runtime function of values and gives the register of its answer. */
  readonly callValue: (symbol: string, args: readonly string[]) => string;
  /** What `typeof` gives, when the program text alone says it. */
  readonly staticTypeof: (node: IRNode, symtab: Symtab) => string | null;
  readonly isTaggedIntLiteral: (node: IRNode) => boolean;
  /** Whether comparisons of integers are made in place (NTSC_INLINE_NUMBER_FASTPATH). */
  readonly intsInPlace: boolean;
}

export interface ConditionEmitter {
  /** Goes to `target` when the truth of `node` is `when`, and on to the next instruction when it is not. */
  branch(node: IRNode, symtab: Symtab, target: string, when: boolean): void;
  /** The boolean of an expression that `isDecision`. */
  value(node: IRNode, symtab: Symtab): string;
}

function typeofTest(node: IRBinary): { operand: IRNode; name: string } | null {
  const { left, right } = node;
  if (left.kind === "Unary" && left.op === "typeof" && right.kind === "StringLiteral") return { operand: left.operand, name: right.value };
  if (right.kind === "Unary" && right.op === "typeof" && left.kind === "StringLiteral") return { operand: right.operand, name: left.value };
  return null;
}
function isEquality(node: IRBinary): boolean { return node.op === "eq" || node.op === "strictEq" || node.op === "ne" || node.op === "strictNe"; }

/** Whether the value of `node` is a boolean better made by jumps than by computing each side. */
export function isDecision(ctx: EmitterContext, node: IRNode): boolean {
  if (ctx.rawLaneActive || ctx.asm.wordSize !== 8) return false;
  if (node.kind === "Unary") return node.op === "not";
  if (node.kind !== "Binary") return false;
  if (node.op === "and" || node.op === "or") return emitsBoxedBoolean(node);
  return isEquality(node) && typeofTest(node) !== null;
}

/** A count of a string: always a tagged integer. */
function isCount(node: IRNode): boolean {
  return node.kind === "Call" && node.callee.kind === "Identifier" &&
    (node.callee.name === NATIVE_TS_STRING_INTRINSICS.lengthNative || node.callee.name === NATIVE_TS_STRING_INTRINSICS.byteLengthNative);
}

export function createConditionEmitter(ctx: EmitterContext, parts: ConditionParts): ConditionEmitter {
  const { asm } = ctx;
  const label = (name: string): string => `.L_${name}_${ctx.ifLabelCounter++}`;

  function branch(node: IRNode, symtab: Symtab, target: string, when: boolean): void {
    if (node.kind === "Unary" && node.op === "not") { branch(node.operand, symtab, target, !when); return; }
    if (node.kind === "Binary" && (node.op === "and" || node.op === "or")) {
      // One true side decides an `or`, one false side an `and`.
      const decides = node.op === "or";
      if (when === decides) {
        branch(node.left, symtab, target, when);
        branch(node.right, symtab, target, when);
        return;
      }
      const past = label("past");
      branch(node.left, symtab, past, decides);
      branch(node.right, symtab, target, when);
      asm.emitLabel(past);
      return;
    }
    if (!ctx.rawLaneActive && asm.wordSize === 8) { words(node, symtab, target, when); return; }
    const value = ctx.emitExpr(node, symtab), flag = emitTruthyFlag(ctx, node, symtab, value);
    onFlag(flag, target, when);
    if (flag !== value) asm.releaseTemp(flag);
    asm.releaseTemp(value);
  }

  function onFlag(flag: string, target: string, when: boolean): void {
    if (when) asm.jumpIfNonZero(flag, target);
    else asm.jumpIfZero(flag, target);
  }
  /** Runs `test` with a label for each answer; the answer that is not `when` is the next instruction. */
  function decide(target: string, when: boolean, test: (yes: string, no: string) => void): void {
    const past = label("past");
    test(when ? target : past, when ? past : target);
    asm.emitLabel(past);
  }

  function words(node: IRNode, symtab: Symtab, target: string, when: boolean): void {
    if (node.kind === "Call" && node.callee.kind === "Identifier" && node.callee.name === NATIVE_TS_ARRAY_INTRINSICS.isArray && node.args.length === 1) {
      const value = ctx.emitExpr(node.args[0]!, symtab);
      decide(target, when, (yes, no) => { asm.jumpIfKind(value, HeapKind.Array, yes); asm.jump(no); });
      asm.releaseTemp(value);
      return;
    }
    if (node.kind === "Binary") {
      const flag = tryEmitNumberLaneFlag(ctx, node, symtab);
      if (flag !== null) { onFlag(flag, target, when); asm.releaseTemp(flag); return; }
      if (isEquality(node) && equality(node, symtab, target, when)) return;
      if ((node.op === "lt" || node.op === "le" || node.op === "gt" || node.op === "ge") && parts.intsInPlace) { order(node, node.op, symtab, target, when); return; }
    }
    const value = ctx.emitExpr(node, symtab), known = inferStaticTruthy(ctx, node, symtab);
    if (known !== "unknown") { if ((known === "truthy") === when) asm.jump(target); }
    else if (emitsBoxedBoolean(node)) asm.jumpIfCompare(value, VALUE_TRUE, when ? "eq" : "ne", target);
    else decide(target, when, (yes, no) => truth(value, yes, no));
    asm.releaseTemp(value);
  }

  function truth(value: string, yes: string, no: string): void {
    const int = label("truth_int"), text = label("truth_text"), boxed = label("truth_boxed");
    asm.jumpIfCompare(value, VALUE_TRUE, "eq", yes);
    asm.jumpIfBits(value, 1, true, int);
    // The constants in order: undefined, null, false, true, NaN, and then the two infinities.
    asm.jumpIfCompare(value, VALUE_NAN, "ule", no);
    asm.jumpIfCompare(value, VALUE_NEG_INFINITY, "ule", yes);
    const word = asm.temp();
    asm.loadHeapKind(word, value);
    asm.jumpIfCompare(word, HeapKind.String, "eq", text);
    asm.jumpIfCompare(word, HeapKind.Number, "ne", yes);
    asm.jump(boxed);
    asm.emitLabel(int);
    asm.jumpIfCompare(value, INT_ZERO, "ne", yes);
    asm.jump(no);
    asm.emitLabel(text);
    asm.loadHeapSize(word, value);
    asm.jumpIfNonZero(word, yes);
    asm.jump(no);
    asm.emitLabel(boxed);
    // Only -0 is boxed among the numbers that are false.
    asm.loadHeapSlot(word, value, 0);
    asm.shlImm(word, word, 1);
    asm.jumpIfNonZero(word, yes);
    asm.jump(no);
    asm.releaseTemp(word);
  }

  /** The word of a constant that is equal to no other word, or undefined. */
  function constantOf(node: IRNode, symtab: Symtab): number | undefined {
    switch (node.kind) {
      case "UndefinedLiteral": return VALUE_UNDEFINED;
      case "NullLiteral": return VALUE_NULL;
      case "BooleanLiteral": return node.value ? VALUE_TRUE : VALUE_FALSE;
      case "Identifier": return node.name === "undefined" && symtab.get("undefined") === undefined ? VALUE_UNDEFINED : undefined;
      default: return undefined;
    }
  }

  function equality(node: IRBinary, symtab: Symtab, target: string, unless: boolean): boolean {
    const when = unless !== (node.op === "ne" || node.op === "strictNe");
    const typed = typeofTest(node);
    if (typed !== null) {
      const known = parts.staticTypeof(typed.operand, symtab);
      if (known !== null) { if ((known === typed.name) === when) asm.jump(target); return true; }
      const value = ctx.emitExpr(typed.operand, symtab);
      decide(target, when, (yes, no) => typeofIs(value, typed.name, yes, no));
      asm.releaseTemp(value);
      return true;
    }
    const right = constantOf(node.right, symtab), constant = right ?? constantOf(node.left, symtab);
    if (constant !== undefined) {
      const value = ctx.emitExpr(right === undefined ? node.right : node.left, symtab);
      // `x == null` is also true for undefined.
      if ((node.op === "eq" || node.op === "ne") && (constant === VALUE_NULL || constant === VALUE_UNDEFINED)) {
        decide(target, when, (yes, no) => { asm.jumpIfCompare(value, VALUE_NULL, "eq", yes); asm.jumpIfCompare(value, VALUE_UNDEFINED, "eq", yes); asm.jump(no); });
      } else asm.jumpIfCompare(value, constant, when ? "eq" : "ne", target);
      asm.releaseTemp(value);
      return true;
    }
    if (isCount(node.left) && isCount(node.right)) {
      // Is the text ASCII: two integers are the same number exactly when they are the same word.
      const [a, b] = operands(node, symtab);
      asm.jumpIfCompare(a, b, when ? "eq" : "ne", target);
      asm.releaseTemp(b);
      asm.releaseTemp(a);
      return true;
    }
    if (!parts.intsInPlace) return false;
    const text = node.left.kind === "StringLiteral" || node.right.kind === "StringLiteral";
    const int = parts.isTaggedIntLiteral(node.left) || parts.isTaggedIntLiteral(node.right);
    const [a, b] = operands(node, symtab);
    decide(target, when, (yes, no) => {
      const other = label("other_word");
      asm.jumpIfCompare(a, b, "ne", other);
      if (!text && !int) asm.jumpIfCompare(a, VALUE_NAN, "eq", no);
      asm.jump(yes);
      asm.emitLabel(other);
      if (!text) asm.jumpIfInts(a, b, true, no);
      ctx.runtimeNumberHelpersUsed = true;
      const answer = parts.callValue("ntsc_value_strict_eq_runtime", [a, b]);
      asm.jumpIfCompare(answer, VALUE_TRUE, "eq", yes);
      asm.jump(no);
      asm.releaseTemp(answer);
    });
    asm.releaseTemp(b);
    asm.releaseTemp(a);
    return true;
  }

  function order(node: IRBinary, op: "lt" | "le" | "gt" | "ge", symtab: Symtab, target: string, when: boolean): void {
    const [a, b] = operands(node, symtab);
    const slow = label("order_slow"), past = label("past");
    asm.jumpIfInts(a, b, false, slow);
    asm.jumpIfCompare(a, b, when ? op : OPPOSITE[op], target);
    asm.jump(past);
    asm.emitLabel(slow);
    ctx.runtimeNumberHelpersUsed = true;
    // The opposite of `<` is not `>=` here: with NaN both are false.
    const answer = parts.callValue(RELATIONAL[op], [a, b]);
    asm.jumpIfCompare(answer, VALUE_TRUE, when ? "eq" : "ne", target);
    asm.releaseTemp(answer);
    asm.emitLabel(past);
    asm.releaseTemp(b);
    asm.releaseTemp(a);
  }

  /** Both sides in order, in registers of their own. The left one waits on the stack: evaluating the right may call. */
  function operands(node: IRBinary, symtab: Symtab): [string, string] {
    const first = ctx.emitExpr(node.left, symtab);
    asm.push(first);
    asm.releaseTemp(first);
    const right = ctx.emitExpr(node.right, symtab);
    // A narrow pool gives out a register that is in use: the left side takes one of its own then.
    let left = asm.temp();
    if (left === right) left = asm.allocVarReg();
    asm.pop(left);
    return [left, right];
  }

  function typeofIs(value: string, name: string, yes: string, no: string): void {
    switch (name) {
      case "number":
        asm.jumpIfBits(value, 1, true, yes);
        asm.jumpIfKind(value, HeapKind.Number, yes);
        asm.jumpIfCompare(value, VALUE_NAN, "eq", yes);
        asm.jumpIfCompare(value, VALUE_POS_INFINITY, "eq", yes);
        asm.jumpIfCompare(value, VALUE_NEG_INFINITY, "eq", yes);
        break;
      case "string": asm.jumpIfKind(value, HeapKind.String, yes); break;
      case "boolean":
        asm.jumpIfCompare(value, VALUE_TRUE, "eq", yes);
        asm.jumpIfCompare(value, VALUE_FALSE, "eq", yes);
        break;
      case "undefined":
        asm.jumpIfCompare(value, VALUE_UNDEFINED, "eq", yes);
        // A place that nothing wrote yet.
        asm.jumpIfCompare(value, 0, "eq", yes);
        break;
      case "function":
        asm.jumpIfKind(value, HeapKind.Function, yes);
        objectIs(value, "__classKind", yes, no);
        return;
      case "symbol": objectIs(value, "__ntsc_symbol", yes, no); return;
      case "object": {
        const plain = label("typeof_plain");
        asm.jumpIfCompare(value, VALUE_NULL, "eq", yes);
        asm.jumpIfBits(value, 7, true, no);
        asm.jumpIfCompare(value, 0, "eq", no);
        const kind = asm.temp();
        asm.loadHeapKind(kind, value);
        asm.jumpIfCompare(kind, HeapKind.Object, "eq", plain);
        asm.jumpIfCompare(kind, HeapKind.String, "eq", no);
        asm.jumpIfCompare(kind, HeapKind.Number, "eq", no);
        asm.jumpIfCompare(kind, HeapKind.Function, "eq", no);
        asm.jump(yes);
        asm.emitLabel(plain);
        firstKeyIs(value, kind, [["__classKind", no], ["__ntsc_symbol", no]], yes);
        asm.releaseTemp(kind);
        return;
      }
    }
    asm.jump(no);
  }
  function objectIs(value: string, key: string, yes: string, no: string): void {
    const plain = label("typeof_plain");
    asm.jumpIfKind(value, HeapKind.Object, plain);
    asm.jump(no);
    asm.emitLabel(plain);
    const word = asm.temp();
    firstKeyIs(value, word, [[key, yes]], no);
    asm.releaseTemp(word);
  }
  /**
   * A class and a symbol are objects whose shape starts with a name of their own (`emitClassObjectAlloc`, KNOWN_ISSUES
   * §226). The names of shapes are interned: comparing the address is enough.
   */
  function firstKeyIs(value: string, word: string, keys: ReadonlyArray<readonly [string, string]>, none: string): void {
    const name = asm.temp();
    asm.loadHeapShape(word, value);
    asm.jumpIfZero(word, none);
    asm.loadFromReg(name, word, 0);
    asm.jumpIfZero(name, none);
    asm.loadFromReg(word, word, asm.wordSize);
    for (const [key, found] of keys) {
      asm.loadGlobalAddress(name, asm.addData(key));
      asm.jumpIfCompare(word, name, "eq", found);
    }
    asm.jump(none);
    asm.releaseTemp(name);
  }

  function value(node: IRNode, symtab: Symtab): string {
    const no = label("decided_no"), done = label("decided");
    branch(node, symtab, no, false);
    const out = asm.temp();
    asm.movImm(out, VALUE_TRUE);
    asm.jump(done);
    asm.emitLabel(no);
    asm.movImm(out, VALUE_FALSE);
    asm.emitLabel(done);
    return out;
  }

  return { branch, value };
}
