/**
 * Where Values meet the lane on x86-64: the entry other code calls, which checks every argument before it changes any
 * (or goes to the general version), and the functions that publish the module constants the lane reads.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows the Value encoding and the calling conventions, not the bodies.
 */
import type { F64FunctionAbi } from "../f64-abi.ts";
import { isIntegerVariable, returnsInteger, TAG_SHIFT } from "./code.ts";
import { KIND_NUMBER, kindOf, NUMBER_PAYLOAD, type Elsewhere, type Machine, type Readiness, type Symbols } from "./machine.ts";
import { WORD_BITS } from "./range.ts";
import { VALUE, type ModuleVariable, type NumericFunction, type Variable } from "./tree.ts";
import { checkKind, emitFunction, floatName, integerName, low8, toDouble, unboxHeap, X86_64_REGISTERS } from "./x86_64.ts";

/** Doubles wait above the registers of the lane's arguments. */
const WAITING = 8;

/** Goes to `fail` unless a number, `shift` bits up in `scratch`, is a word: the bits above it are all equal. */
function checkWord(scratch: string, shift: number, fail: string): string[] {
  return [`sarq $${shift + WORD_BITS}, ${scratch}`, `addq $1, ${scratch}`, `cmpq $1, ${scratch}`, `ja ${fail}`];
}

/** Changes rax, r11 and xmm15 only: r10 may hold the call info of the general version. */
export function emitEntry(fn: NumericFunction, prefix: string, lane: string, other: Elsewhere, abi: F64FunctionAbi | undefined, ready: Readiness, symbols: Symbols): string[] {
  const out: string[] = [], fail = `.L_num_${prefix}_general`, { generalArguments } = X86_64_REGISTERS;
  let label = 0;
  const fresh = (): string => { label += 1; return `.L_num_${prefix}_e${label}`; };
  const start = `.L_num_${prefix}_start`;
  if (other.kind === "words") out.push(`${start}:`);
  if (ready.published) out.push(`cmpq $${ready.published.count}, ${ready.published.label}(%rip)`, `jne ${fail}`);
  for (const slot of ready.guarded) {
    const heap = fresh(), done = fresh();
    // An integer as wide as a word, a number in the heap, or one of the special numbers.
    out.push(
      `movq ${slot}(%rip), %rax`, "testb $1, %al", `je ${heap}`, ...checkWord("%rax", TAG_SHIFT, fail), `jmp ${done}`,
      `${heap}:`, "testb $7, %al", `jne ${done}`, "testq %rax, %rax", `je ${done}`, `cmpq $${KIND_NUMBER}, (%rax)`, `jne ${fail}`, `${done}:`,
    );
  }
  const real = (i: number): number => abi?.fpParams.indexOf(i) ?? -1;
  /** The register of an argument that is a Value. */
  const value = (i: number): string => {
    if (i < generalArguments) return integerName(i + 1);
    out.push(`movq ${8 + (i - generalArguments) * 8}(%rsp), %r11`);
    return "%r11";
  };
  // The analysis took `integral` parameters for word integers, even one the body keeps in a floating-point register.
  const check = (p: Variable, i: number): void => {
    if (real(i) >= 0) {
      const from = floatName(real(i));
      if (p.type === "number" && p.integral) {
        out.push(`cvttsd2siq ${from}, %rax`, ...toDouble("%rax", "%xmm15"), "movq %xmm15, %rax", `movq ${from}, %r11`, "cmpq %rax, %r11", `jne ${fail}`, `cvttsd2siq ${from}, %rax`, ...checkWord("%rax", 0, fail));
      }
      return;
    }
    if (p.type === "value") return;
    const from = value(i);
    if (p.type === "number") {
      if (p.integral) { out.push(`testb $1, ${low8(from)}`, `je ${fail}`, `movq ${from}, %rax`, ...checkWord("%rax", TAG_SHIFT, fail)); return; }
      // A word that the double does not hold is not a number of the language: an address with a mark in its high byte.
      const heap = fresh(), special = fresh(), done = fresh();
      out.push(
        `testb $1, ${low8(from)}`, `je ${heap}`, `movq ${from}, %rax`, `sarq $${TAG_SHIFT}, %rax`, ...toDouble("%rax", "%xmm15"), "cvttsd2siq %xmm15, %r11", "cmpq %rax, %r11", `jne ${fail}`, `jmp ${done}`,
        `${heap}:`, `testb $7, ${low8(from)}`, `jne ${special}`, ...checkKind(from, KIND_NUMBER, fail), `jmp ${done}`,
        `${special}:`, `cmpq $${VALUE.nan}, ${from}`, `je ${done}`, `cmpq $${VALUE.infinity}, ${from}`, `je ${done}`, `cmpq $${VALUE.negativeInfinity}, ${from}`, `jne ${fail}`, `${done}:`,
      );
    } else if (p.type === "boolean") {
      const done = fresh();
      out.push(`cmpq $${VALUE.true}, ${from}`, `je ${done}`, `cmpq $${VALUE.false}, ${from}`, `jne ${fail}`, `${done}:`);
    } else out.push(...checkKind(from, kindOf(p.type), fail));
  };
  fn.params.forEach(check);
  abi?.fpParams.forEach((_, k) => out.push(`movapd ${floatName(k)}, ${floatName(WAITING + k)}`));
  let integers = 0, reals = 0;
  // Argument i goes to a register numbered at most i: a register is overwritten only after it was read.
  fn.params.forEach((p, i) => {
    const integer = isIntegerVariable(p), to = integer ? integerName(integers++) : floatName(reals++);
    if (real(i) >= 0) { const from = floatName(WAITING + real(i)); out.push(integer ? `cvttsd2siq ${from}, ${to}` : `movapd ${from}, ${to}`); return; }
    const from = value(i);
    if (p.type === "number") {
      if (integer) { out.push(...(from === to ? [] : [`movq ${from}, ${to}`]), `sarq $${TAG_SHIFT}, ${to}`); return; }
      const heap = fresh(), done = fresh(), tagged = [`movq ${from}, %rax`, `sarq $${TAG_SHIFT}, %rax`, ...toDouble("%rax", to)];
      if (p.integral) out.push(...tagged);
      else out.push(`testb $1, ${low8(from)}`, `je ${heap}`, ...tagged, `jmp ${done}`, `${heap}:`, ...unboxHeap(to, from, fresh, done), `${done}:`);
    } else if (p.type === "boolean") out.push(`cmpq $${VALUE.true}, ${from}`, "sete %al", `movzbl %al, %eax`, `movq %rax, ${to}`);
    else if (from !== to) out.push(`movq ${from}, ${to}`);
  });
  const inDouble = abi?.returnsFp === true, integer = returnsInteger(fn);
  if (fn.result === "string" || fn.result === "value" || (fn.result === "number" && inDouble && !integer)) out.push(`jmp ${lane}`);
  else {
    out.push("pushq %rbp", "movq %rsp, %rbp", `call ${lane}`);
    if (fn.result === null) out.push(`movl $${VALUE.undefined}, %eax`);
    else if (fn.result === "boolean") out.push(`leaq ${VALUE.false}(,%rax,${2 ** TAG_SHIFT}), %rax`);
    else if (inDouble) out.push(...toDouble("%rax", "%xmm0"));
    else if (integer) out.push(`leaq 1(,%rax,${2 ** TAG_SHIFT}), %rax`);
    else out.push(`call ${symbols.numberFromDouble}`);
    out.push("popq %rbp", "ret");
  }
  // Nothing was checked, so nothing comes here.
  if (fn.params.length === 0 && !ready.published && ready.guarded.length === 0) return out;
  out.push(`${fail}:`);
  if (other.kind === "words") out.push(`movl $${fn.params.length}, %eax`, `leaq ${start}(%rip), %r11`);
  out.push(`jmp ${other.label}`);
  return out;
}

/** rax has the number of arguments, r11 where to go back; the bit 8 of rax says that one changed. No general version is ahead: r10 and rdi are free. */
export function emitWords(count: number): string[] {
  const out: string[] = [];
  for (let i = 1; i <= count; i++) {
    const value = integerName(i), next = `.L_num_words_${i}`;
    out.push(
      ...checkKind(value, KIND_NUMBER, next), `movsd ${NUMBER_PAYLOAD}(${value}), %xmm15`, "cvttsd2siq %xmm15, %r10", ...toDouble("%r10", "%xmm14"),
      "ucomisd %xmm14, %xmm15", `jne ${next}`, `jp ${next}`, "movq %r10, %rdi", ...checkWord("%rdi", 0, next),
      `leaq 1(,%r10,${2 ** TAG_SHIFT}), ${value}`, "orl $256, %eax", `${next}:`,
    );
    if (i < count) out.push(`cmpb $${i}, %al`, "je .L_num_words_done");
  }
  out.push(".L_num_words_done:", "cmpl $256, %eax", "jb .L_num_words_end", "jmp *%r11", ".L_num_words_end:", "ud2");
  return out;
}

/** Changes r10 and r11 only. */
export function emitPublish(variable: ModuleVariable, slot: string, raw: string | null, ready: string, prefix: string): string[] {
  const skip = `.L_num_${prefix}_skip`, out = [`movq ${slot}(%rip), %r10`];
  if (raw !== null) out.push("testb $1, %r10b", `je ${skip}`, "movq %r10, %r11", ...checkWord("%r11", TAG_SHIFT, skip), `sarq $${TAG_SHIFT}, %r10`, `movq %r10, ${raw}(%rip)`);
  else out.push(...checkKind("%r10", kindOf(variable.type), skip));
  out.push(`addq $1, ${ready}(%rip)`, `${skip}:`, "ret");
  return out;
}

export function emitAbsent(ready: string): string[] { return [`addq %rax, ${ready}(%rip)`, "ret"]; }

export const X86_64: Machine = { registers: X86_64_REGISTERS, emitFunction, emitEntry, emitWords, emitPublish, emitAbsent };
