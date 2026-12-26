/**
 * Value-tag helpers for truthy/nullish decisions.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * This module centralizes runtime/compile-time checks so condition semantics are consistent.
 */
import { STRING_FLAG_HAS_SURROGATE } from "../../runtime/string-core.ts";
import { VALUE_TRUE } from "../../runtime/value-core.ts";
import type { IRNode } from "../../ir/nodes.ts";
import type { EmitterContext, Symtab } from "./context.ts";

export type StaticTruthy = "truthy" | "falsy" | "unknown";
export type StaticNullish = "nullish" | "nonNullish" | "unknown";

export function inferStaticNullish(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
): StaticNullish {
  if (node.kind === "NullLiteral" || node.kind === "UndefinedLiteral") {
    return "nullish";
  }
  if (
    node.kind === "Literal" ||
    node.kind === "BooleanLiteral" ||
    node.kind === "StringLiteral" ||
    node.kind === "TemplateLiteral" ||
    node.kind === "ObjectLiteral" ||
    node.kind === "ArrayLiteral" ||
    node.kind === "Closure" ||
    node.kind === "NewError" ||
    node.kind === "CheckPresence" ||
    node.kind === "SetPresence" ||
    node.kind === "ClearPresence"
  ) {
    return "nonNullish";
  }
  if (node.kind === "Identifier") {
    if (node.name === "undefined") return "nullish";
    const slot = symtab.get(node.name);
    if (!slot) return "unknown";
    const type = ctx.varTypes.get(slot);
    if (type === "null" || type === "undefined") return "nullish";
      if (
        type === "number" ||
        type === "fractional-number" ||
        type === "boolean" ||
        type === "string" ||
        type === "exception" ||
      type === "object" ||
      type === "array" ||
      type === "function" ||
      type === "error"
    ) {
      return "nonNullish";
    }
  }
  return "unknown";
}

export function inferStaticTruthy(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
): StaticTruthy {
  switch (node.kind) {
    case "Literal":
      return node.value === 0 ? "falsy" : "truthy";
    case "BooleanLiteral":
      return node.value ? "truthy" : "falsy";
    case "NullLiteral":
    case "UndefinedLiteral":
      return "falsy";
    case "StringLiteral":
      return node.value.length > 0 ? "truthy" : "falsy";
    case "TemplateLiteral":
      return node.quasis.join("").length > 0 || node.expressions.length > 0
        ? "truthy"
        : "falsy";
    case "ObjectLiteral":
    case "ArrayLiteral":
    case "Closure":
    case "NewError":
      return "truthy";
    case "SetPresence":
    case "ClearPresence":
      return "truthy";
    case "CheckPresence":
      return "unknown";
    case "LoadField":
    case "StoreField":
      return "unknown";
    case "Identifier": {
      if (node.name === "undefined") return "falsy";
      const slot = symtab.get(node.name);
      if (!slot) return "unknown";
      const t = ctx.varTypes.get(slot);
      if (t === "null" || t === "undefined") return "falsy";
      if (t === "string") {
        const len = ctx.varStringKnownLength.get(slot);
        if (typeof len === "number") {
          return len > 0 ? "truthy" : "falsy";
        }
      }
      // A number, fractional or not, may still be 0, -0 or NaN: never static.
      if (
        t === "object" ||
        t === "array" ||
        t === "function" ||
        t === "error" ||
        t === "exception"
      ) {
        return "truthy";
      }
      return "unknown";
    }
    default:
      return "unknown";
  }
}

// Prove the emitted Value from the operator, never from a declared type.
// Bound repeated visits to long short-circuit chains during compilation.
export function emitsBoxedBoolean(node: IRNode, depth = 0): boolean {
  if (node.kind === "BooleanLiteral") return true;
  if (node.kind === "Unary") return node.op === "not";
  if (node.kind !== "Binary") return false;
  switch (node.op) {
    case "eq":
    case "ne":
    case "strictEq":
    case "strictNe":
    case "lt":
    case "le":
    case "gt":
    case "ge":
    case "instanceOf":
      return true;
    case "and":
    case "or":
      return depth < 8 && emitsBoxedBoolean(node.left, depth + 1) && emitsBoxedBoolean(node.right, depth + 1);
    default:
      return false;
  }
}

export function emitTruthyFlag(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
  valueReg?: string,
): string {
  // Lane raw: a palavra crua É a flag — truthiness e `!== 0`, sem tag para inspecionar.
  if (ctx.rawLaneActive) {
    const reg = valueReg ?? ctx.emitExpr(node, symtab);
    // O temp do flag pode ser o PROPRIO `reg` (o pool reentrega registradores que o
    // emitter ja soltou — e o `reg` de uma expressao recem-emitida e frequentemente
    // o topo do pool). `movImm(flag, 0)` zeraria o valor antes do cmp. Usa um zero
    // materializado em OUTRO registrador e escreve o flag por ultimo.
    const flag = ctx.asm.temp();
    const zero = flag === reg ? ctx.asm.temp() : flag;
    ctx.asm.movImm(zero, 0);
    ctx.asm.cmp(flag, reg, zero, "strictNe");
    if (zero !== flag) ctx.asm.releaseTemp(zero);
    if (valueReg === undefined && reg !== flag) ctx.asm.releaseTemp(reg);
    return flag;
  }
  const staticState = inferStaticTruthy(ctx, node, symtab);
  let flag = flagRegisterBesides(ctx, valueReg);
  if (staticState === "truthy") {
    ctx.asm.movImm(flag, 1);
    return flag;
  }
  if (staticState === "falsy") {
    ctx.asm.movImm(flag, 0);
    return flag;
  }

  if (valueReg !== undefined && emitsBoxedBoolean(node)) {
    ctx.asm.movImm(flag, VALUE_TRUE);
    ctx.asm.cmp(flag, valueReg, flag, "strictEq");
    return flag;
  }

  if (ctx.inferVarType(node) === "fractional-number") {
    const reg = valueReg ?? ctx.emitExpr(node, symtab);
    if (reg === flag) flag = ctx.asm.allocVarReg();
    ctx.runtimeNumberHelpersUsed = true;
    // The call clobbers every caller-saved register, including the value's own
    // when the pool handed out the return register (x86_64 pools %rax), and a
    // caller that passed `valueReg` (`a || b`) reads it after the flag.
    const preserved = [...new Set([...ctx.asm.callerSavedTempRegs(), reg])].filter((saved) => saved !== flag);
    for (const saved of preserved) ctx.asm.push(saved);
    ctx.asm.mov(ctx.asm.arg(0), reg);
    ctx.asm.call("ntsc_number_truthy_flag_runtime");
    if (flag !== ctx.asm.returnReg) ctx.asm.mov(flag, ctx.asm.returnReg);
    for (let index = preserved.length - 1; index >= 0; index--) ctx.asm.pop(preserved[index]!);
    if (!valueReg) ctx.asm.releaseTemp(reg);
    return flag;
  }

  const reg = valueReg ?? ctx.emitExpr(node, symtab);
  if (reg === flag) flag = ctx.asm.allocVarReg();
  ctx.asm.emitTruthyValueFlag(flag, reg);
  if (!valueReg) ctx.asm.releaseTemp(reg);
  return flag;
}

/**
 * A register for a truthiness or nullish flag that is not the value's. An over-subscribed
 * pool hands out a register still in use, and the value's own is the likeliest
 * (it is often the one handed out last); the flag written there loses the value
 * the caller still reads (`a && b` and `a ?? b` return it, `!x` tests it). A var
 * register takes the flag then (KNOWN_ISSUES §99).
 */
function flagRegisterBesides(ctx: EmitterContext, valueReg: string | undefined): string {
  const flag = ctx.asm.temp();
  if (valueReg === undefined || flag !== valueReg) return flag;
  ctx.asm.releaseTemp(flag);
  return ctx.asm.allocVarReg();
}

export function emitNullishFlag(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
  valueReg?: string,
  options: { skipStaticInference?: boolean } = {},
): string {
  const staticState = options.skipStaticInference
    ? "unknown"
    : inferStaticNullish(ctx, node, symtab);
  const flag = flagRegisterBesides(ctx, valueReg);
  if (staticState === "nullish") {
    ctx.asm.movImm(flag, 1);
    return flag;
  }
  if (staticState === "nonNullish") {
    ctx.asm.movImm(flag, 0);
    return flag;
  }

  const reg = valueReg ?? ctx.emitExpr(node, symtab);
  ctx.asm.isNullishValue(flag, reg);
  if (!valueReg) ctx.asm.releaseTemp(reg);
  return flag;
}

export function emitNullishFlagFromValue(
  ctx: EmitterContext,
  valueReg: string,
): string {
  const flag = flagRegisterBesides(ctx, valueReg);
  ctx.asm.isNullishValue(flag, valueReg);
  return flag;
}

/** Counts the UTF-16 units of a string made from outside text (its `length` was the byte count). `value` keeps the string. */
export function emitStringSeal(ctx: EmitterContext, value: string): void {
  // The 32-bit target still counts bytes (KNOWN_ISSUES §433).
  if (ctx.asm.wordSize === 4) return;
  ctx.runtimeStrsliceUsed = true;
  ctx.asm.mov(ctx.asm.arg(0), value);
  ctx.asm.call("ntsc_string_seal");
  ctx.asm.mov(value, ctx.asm.returnReg);
}

/** `out` = the text of string `value` as it leaves the program: U+FFFD for each half of a surrogate pair. A call, so it clobbers. */
export function emitStringOut(ctx: EmitterContext, out: string, value: string): void {
  if (ctx.asm.wordSize === 4) {
    ctx.asm.mov(out, value);
    return;
  }
  ctx.runtimeStrsliceUsed = true;
  const same = `.L_string_out_${ctx.labelCounter++}`;
  const flag = ctx.asm.temp();
  ctx.asm.loadFromReg(flag, value, 8);
  ctx.asm.andImm(flag, flag, STRING_FLAG_HAS_SURROGATE);
  ctx.asm.mov(out, value);
  ctx.asm.jumpIfZero(flag, same);
  ctx.asm.releaseTemp(flag);
  ctx.asm.mov(ctx.asm.arg(0), out);
  ctx.asm.call("ntsc_string_out");
  ctx.asm.mov(out, ctx.asm.returnReg);
  ctx.asm.emitLabel(same);
}
