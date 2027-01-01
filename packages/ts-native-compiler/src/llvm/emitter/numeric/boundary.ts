/**
 * Where Values meet the lane on ARM64: the entry other code calls, which checks and untags the arguments (or goes to the general
 * version), and the functions that publish the module constants the lane reads.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows the Value encoding and the calling conventions, not the bodies.
 */
import type { F64FunctionAbi } from "../f64-abi.ts";
import { isIntegerVariable, returnsInteger, TAG_SHIFT } from "./code.ts";
import { addressOf, ARM64_REGISTERS, emitFunction, moveBits } from "./arm64.ts";
import { hexBits, KIND_NUMBER, kindOf, NUMBER_PAYLOAD, type Elsewhere, type Machine, type Readiness, type Symbols } from "./machine.ts";
import { WORD_BITS } from "./range.ts";
import { VALUE, type ModuleVariable, type NumericFunction } from "./tree.ts";

const REGISTER_ARGUMENTS = ARM64_REGISTERS.generalArguments;

/** Goes to `fail` unless `value` is a heap object of that kind. Changes x16. */
function checkKind(value: string, kind: number, fail: string): string[] {
  return [`tst ${value}, #7`, `b.ne ${fail}`, `cbz ${value}, ${fail}`, `ldr x16, [${value}]`, `cmp x16, #${kind}`, `b.ne ${fail}`];
}

/**
 * The entry of `fn` for code outside the lane, with the general convention: Values in x1..x7 and then on the stack, or
 * the doubles that `abi` puts in d0...
 */
export function emitEntry(fn: NumericFunction, prefix: string, lane: string, other: Elsewhere, abi: F64FunctionAbi | undefined, ready: Readiness, symbols: Symbols): string[] {
  const out: string[] = [], fail = `.L_num_${prefix}_general`, early = `.L_num_${prefix}_early`, extra = Math.max(0, fn.params.length - REGISTER_ARGUMENTS), frame = Math.ceil(extra / 2) * 16;
  let label = 0;
  const fresh = (): string => { label += 1; return `.L_num_${prefix}_e${label}`; };
  const start = `.L_num_${prefix}_start`;
  if (other.kind === "words") out.push(`${start}:`);
  if (ready.published) {
    const { page, low } = addressOf(symbols, ready.published.label);
    out.push(`adrp x16, ${page}`, `ldr x16, [x16, ${low}]`, `cmp x16, #${ready.published.count}`, `b.ne ${early}`);
  }
  for (const slot of ready.guarded) {
    const { page, low } = addressOf(symbols, slot), heap = fresh(), done = fresh();
    // An integer as wide as a word, a number in the heap, or one of the special numbers.
    out.push(
      `adrp x16, ${page}`, `ldr x16, [x16, ${low}]`, `tbz x16, #0, ${heap}`, `sbfx x17, x16, #${TAG_SHIFT}, #${WORD_BITS + 1}`, `cmp x17, x16, asr #${TAG_SHIFT}`, `b.ne ${early}`, `b ${done}`,
      `${heap}:`, "tst x16, #7", `b.ne ${done}`, `cbz x16, ${done}`, "ldr x17, [x16]", `cmp x17, #${KIND_NUMBER}`, `b.ne ${early}`, `${done}:`,
    );
  }
  if (frame > 0) out.push(`sub sp, sp, #${frame}`);
  /** Untagged arguments wait here, so that the originals are intact if a later one fails. */
  const waiting: { readonly float: boolean; readonly at: string; readonly inFrame: boolean }[] = [];
  // The analysis took `integral` parameters for word integers, even one the body keeps in a floating-point register.
  fn.params.forEach((p, i) => {
    const inFrame = i >= REGISTER_ARGUMENTS, integer = isIntegerVariable(p), whole = p.integral, real = abi ? abi.fpParams.indexOf(i) : -1;
    const x = inFrame ? "x8" : `x${9 + i}`, d = inFrame ? "d30" : `d${16 + i}`;
    let value = `x${i + 1}`;
    if (inFrame && real < 0) { value = "x8"; out.push(`ldr x8, [sp, #${frame + (i - REGISTER_ARGUMENTS) * 8}]`); }
    if (p.type === "number") {
      if (real >= 0) {
        if (whole) out.push(`fcvtzs ${x}, d${real}`, `scvtf d31, ${x}`, "fmov x16, d31", `fmov x17, d${real}`, "cmp x16, x17", `b.ne ${fail}`, `sbfx x16, ${x}, #0, #${WORD_BITS + 1}`, `cmp x16, ${x}`, `b.ne ${fail}`);
        if (!integer) out.push(`fmov ${d}, d${real}`);
      } else if (whole) {
        out.push(`tbz ${value}, #0, ${fail}`, `sbfx x16, ${value}, #${TAG_SHIFT}, #${WORD_BITS + 1}`, `cmp x16, ${value}, asr #${TAG_SHIFT}`, `b.ne ${fail}`, integer ? `mov ${x}, x16` : `scvtf ${d}, x16`);
      } else {
        const heap = fresh(), special = fresh(), done = fresh();
        out.push(
          `tbz ${value}, #0, ${heap}`, `asr x16, ${value}, #${TAG_SHIFT}`, `scvtf ${d}, x16`,
          // A word that the double does not hold is not a number of the language: an address with a mark in its high byte.
          `fcvtzs x17, ${d}`, "cmp x17, x16", `b.ne ${fail}`, `b ${done}`,
          `${heap}:`, `tst ${value}, #7`, `b.ne ${special}`, ...checkKind(value, KIND_NUMBER, fail), `ldr ${d}, [${value}, #${NUMBER_PAYLOAD}]`, `b ${done}`,
          `${special}:`, ...moveBits("x17", hexBits(NaN)), `cmp ${value}, #${VALUE.nan}`, `b.lo ${fail}`, `fmov ${d}, x17`, `b.eq ${done}`,
          ...moveBits("x17", hexBits(Infinity)), `fmov ${d}, x17`, `cmp ${value}, #${VALUE.infinity}`, `b.eq ${done}`, `fneg ${d}, ${d}`, `cmp ${value}, #${VALUE.negativeInfinity}`, `b.ne ${fail}`,
          `${done}:`,
        );
      }
    } else if (p.type === "boolean") {
      out.push(`cmp ${value}, #${VALUE.true}`, "cset x16, eq", `ccmp ${value}, #${VALUE.false}, #4, ne`, `b.ne ${fail}`, `mov ${x}, x16`);
    } else out.push(...(p.type === "value" ? [] : checkKind(value, kindOf(p.type), fail)), ...(x === value ? [] : [`mov ${x}, ${value}`]));
    const float = !integer, at = inFrame ? `[sp, #${(i - REGISTER_ARGUMENTS) * 8}]` : float ? d : x;
    if (inFrame) out.push(`str ${float ? d : x}, ${at}`);
    waiting.push({ float, at, inFrame });
  });
  let integers = 0, reals = 0;
  // Argument i goes to a register numbered at most i: a register is overwritten only after it was read.
  for (const { float, at, inFrame } of waiting) {
    const to = float ? `d${reals++}` : `x${integers++}`;
    if (to !== at) out.push(inFrame ? `ldr ${to}, ${at}` : `${float ? "fmov" : "mov"} ${to}, ${at}`);
  }
  if (frame > 0) out.push(`add sp, sp, #${frame}`);
  const inDouble = abi?.returnsFp === true, integer = returnsInteger(fn);
  if (fn.result === "string" || fn.result === "value" || (fn.result === "number" && inDouble && !integer)) out.push(`b ${lane}`);
  else {
    out.push("stp x29, x30, [sp, #-16]!", "mov x29, sp", `bl ${lane}`);
    if (fn.result === null) out.push(`mov x0, #${VALUE.undefined}`);
    else if (fn.result === "boolean") out.push(`lsl x0, x0, #${TAG_SHIFT}`, `add x0, x0, #${VALUE.false}`);
    else if (inDouble) out.push("scvtf d0, x0");
    else if (integer) out.push(`lsl x0, x0, #${TAG_SHIFT}`, "add x0, x0, #1");
    else out.push(`bl ${symbols.numberFromDouble}`);
    out.push("ldp x29, x30, [sp], #16", "ret");
  }
  // Nothing was checked, so nothing comes here.
  if (fn.params.length === 0 && !ready.published && ready.guarded.length === 0) return out;
  out.push(`${fail}:`, ...(frame > 0 ? [`add sp, sp, #${frame}`] : []), `${early}:`);
  if (other.kind === "words") out.push("mov x15, #0", `mov x16, #${fn.params.length}`, `adr x17, ${start}`);
  out.push(`b ${other.label}`);
  return out;
}

/** x16 has the number of arguments, x17 where to go back, x15 zero. */
export function emitWords(count: number): string[] {
  const out: string[] = [];
  for (let i = 1; i <= count; i++) {
    const value = `x${i}`, next = `.L_num_words_${i}`;
    out.push(
      `tst ${value}, #7`, `b.ne ${next}`, `cbz ${value}, ${next}`, `ldr x9, [${value}]`, `cmp x9, #${KIND_NUMBER}`, `b.ne ${next}`,
      `ldr d30, [${value}, #${NUMBER_PAYLOAD}]`, "fcvtzs x9, d30", "scvtf d31, x9", "fcmp d30, d31", `b.ne ${next}`,
      `sbfx x10, x9, #0, #${WORD_BITS + 1}`, "cmp x10, x9", `b.ne ${next}`, `lsl x9, x9, #${TAG_SHIFT}`, `add ${value}, x9, #1`, "mov x15, #1", `${next}:`,
    );
    if (i < count) out.push(`cmp x16, #${i}`, "b.eq .L_num_words_done");
  }
  out.push(".L_num_words_done:", "cbz x15, .L_num_words_end", "br x17", ".L_num_words_end:", "brk #1");
  return out;
}

/** Runs once, right after the declaration of the variable: only x16 and x17 change. */
export function emitPublish(variable: ModuleVariable, slot: string, raw: string | null, ready: string, prefix: string, symbols: Symbols): string[] {
  const from = addressOf(symbols, slot), counter = addressOf(symbols, ready), skip = `.L_num_${prefix}_skip`, out = [`adrp x16, ${from.page}`, `ldr x16, [x16, ${from.low}]`];
  if (raw !== null) {
    const to = addressOf(symbols, raw);
    out.push(`tbz x16, #0, ${skip}`, `sbfx x17, x16, #${TAG_SHIFT}, #${WORD_BITS + 1}`, `cmp x17, x16, asr #${TAG_SHIFT}`, `b.ne ${skip}`, `adrp x16, ${to.page}`, `str x17, [x16, ${to.low}]`);
  } else {
    out.push("tst x16, #7", `b.ne ${skip}`, `cbz x16, ${skip}`, "ldr x17, [x16]", `cmp x17, #${kindOf(variable.type)}`, `b.ne ${skip}`);
  }
  out.push(`adrp x16, ${counter.page}`, `ldr x17, [x16, ${counter.low}]`, "add x17, x17, #1", `str x17, [x16, ${counter.low}]`, `${skip}:`, "ret");
  return out;
}

export function emitAbsent(ready: string, symbols: Symbols): string[] {
  const counter = addressOf(symbols, ready);
  return [`adrp x16, ${counter.page}`, `ldr x17, [x16, ${counter.low}]`, "add x17, x17, x0", `str x17, [x16, ${counter.low}]`, "ret"];
}

export const ARM64: Machine = { registers: ARM64_REGISTERS, emitFunction, emitEntry, emitWords, emitPublish, emitAbsent };
