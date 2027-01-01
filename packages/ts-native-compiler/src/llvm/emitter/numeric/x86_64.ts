/**
 * Text of x86-64 functions from allocated code, and the moves the calling convention needs. The convention is the System
 * V one on every system; on Windows only the calls to the C library differ.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Decides nothing about values: `code.ts` chose the operations and `registers.ts` the registers.
 */
import { VALUE } from "./tree.ts";
import { TAG_SHIFT, type Condition, type FloatOp, type Instruction, type InstructionOf, type IntegerOp, type Reg, type Test } from "./code.ts";
import { hexBits, inOrder, KIND_ADDRESS, KIND_STRING, NUMBER_PAYLOAD, type RegisterFile, type Symbols } from "./machine.ts";
import { argumentIndex, type Allocation, type Place } from "./registers.ts";

const INTEGERS = ["%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9", "%rbx", "%r12", "%r13", "%r14", "%r15"] as const;
export const integerName = (number: number): string => INTEGERS[number]!;
export const floatName = (number: number): string => `%xmm${number}`;

/** rax, r10, r11 and xmm12..xmm15 are left for the emission of one instruction. */
export const X86_64_REGISTERS: RegisterFile = {
  integerCaller: [0, 1, 2, 3, 4, 5], integerCallee: [6, 7, 8, 9, 10],
  floatCaller: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], floatCallee: [],
  integerArguments: 6, floatArguments: 8, generalArguments: 5, integerResult: null,
};

const SCRATCH = ["%r11", "%r10", "%rax"] as const, FLOAT_SCRATCH = ["%xmm15", "%xmm14", "%xmm13"] as const, SPARE = "%xmm12";
const PAGE = 4096;

/** The low bytes of an integer register. */
function part(register: string, bytes: 1 | 2 | 4): string {
  const name = register.slice(1), old = /^r([abcd]x|[sd]i)$/.exec(name)?.[1];
  if (!old) return `%${name}${bytes === 4 ? "d" : bytes === 2 ? "w" : "b"}`;
  return bytes === 4 ? `%e${old}` : bytes === 2 ? `%${old}` : `%${old.endsWith("x") ? old[0] : old}l`;
}
export const low32 = (register: string): string => part(register, 4);
export const low8 = (register: string): string => part(register, 1);
const isFloatName = (register: string): boolean => register.startsWith("%xmm");
function isInt32(value: bigint | number): boolean { return value >= -(2 ** 31) && value < 2 ** 31; }

/** Loads a 64-bit pattern; the flags stay as they were. */
export function moveBits(to: string, bits: bigint): string {
  const signed = BigInt.asIntN(64, bits);
  if (signed >= 0n && signed < 2n ** 32n) return `movl $${signed}, ${low32(to)}`;
  return isInt32(signed) ? `movq $${signed}, ${to}` : `movabsq $${signed}, ${to}`;
}
/** Loads a double through rax; the flags stay as they were. */
export function moveReal(to: string, value: number): string[] {
  return Object.is(value, 0) ? [`xorps ${to}, ${to}`] : [moveBits("%rax", hexBits(value)), `movq %rax, ${to}`];
}
export function toDouble(from: string, to: string): string[] { return [`xorps ${to}, ${to}`, `cvtsi2sdq ${from}, ${to}`]; }

/** How the flags say that a condition holds: with any of the codes, or only with all of them. */
interface Held { readonly codes: readonly string[]; readonly all: boolean }
const NOT: Readonly<Record<string, string>> = { e: "ne", ne: "e", p: "np", np: "p" };
const INTEGER_CODES: Readonly<Record<Condition, string>> = { eq: "e", ne: "ne", lt: "l", le: "le", gt: "g", ge: "ge", lo: "b", ls: "be", hi: "a", hs: "ae", mi: "s", pl: "ns" };
/** ucomisd sets the flags as an unsigned comparison does, and for a NaN as if below and equal. */
const FLOAT_CODES: Readonly<Partial<Record<Condition, { readonly code: string; readonly swapped: boolean }>>> = {
  gt: { code: "a", swapped: false }, ge: { code: "ae", swapped: false }, le: { code: "be", swapped: false }, lt: { code: "b", swapped: false },
  mi: { code: "a", swapped: true }, ls: { code: "ae", swapped: true }, pl: { code: "be", swapped: true }, hi: { code: "b", swapped: true },
};
const PLAIN: Readonly<Partial<Record<IntegerOp, { readonly name: string; readonly commutes: boolean }>>> = {
  add: { name: "addq", commutes: true }, sub: { name: "subq", commutes: false }, mul: { name: "imulq", commutes: true },
  and: { name: "andq", commutes: true }, orr: { name: "orq", commutes: true }, eor: { name: "xorq", commutes: true },
};
const FLOAT_PLAIN: Readonly<Partial<Record<FloatOp, { readonly name: string; readonly commutes: boolean }>>> = {
  fadd: { name: "addsd", commutes: true }, fsub: { name: "subsd", commutes: false }, fmul: { name: "mulsd", commutes: true }, fdiv: { name: "divsd", commutes: false },
};
const SHIFTS: Readonly<Partial<Record<IntegerOp, { readonly name: string; readonly word: boolean }>>> = {
  shlWord: { name: "shll", word: true }, shrWord: { name: "sarl", word: true }, ushrWord: { name: "shrl", word: true },
  lsl: { name: "shlq", word: false }, asr: { name: "sarq", word: false }, lsr: { name: "shrq", word: false },
};

class Emission {
  private readonly lines: string[] = [];
  /** Rare paths, after the function. */
  private readonly cold: string[] = [];
  private readonly frame: number;
  private readonly links: boolean;
  private at = 0;
  private next = 0;
  /** Bytes of arguments on the stack, below the frame. */
  private pushed = 0;

  constructor(private readonly prefix: string, private readonly a: Allocation, private readonly symbols: Symbols) {
    if (a.savedFloats.length > 0) throw new Error("[emit] numeric: no floating-point register survives a call here");
    this.frame = Math.ceil((a.savedIntegers.length + a.slots) / 2) * 16;
    this.links = a.code.list.some((i) => i.op === "call" || i.op === "box" || i.op === "checkText");
  }

  run(): string[] {
    if (this.links) this.out("pushq %rbp", "movq %rsp, %rbp");
    this.out(...this.reserve(this.frame), ...this.a.savedIntegers.map((number, i) => `movq ${integerName(number)}, ${i * 8}(%rsp)`));
    this.params();
    const { list } = this.a.code;
    for (this.at = 0; this.at < list.length; this.at++) this.instruction(list[this.at]!);
    return [...this.lines, ...this.cold];
  }

  private out(...lines: string[]): void { this.lines.push(...lines); }
  private fresh(): string { this.next += 1; return `.L_num_${this.prefix}_c${this.next}`; }

  /** Windows commits the stack one page at a time, and only when the next one is touched. */
  private reserve(size: number): string[] {
    const out: string[] = [];
    for (let left = size; left > 0; left -= PAGE) out.push(`subq $${Math.min(left, PAGE)}, %rsp`, ...(left > PAGE ? ["orq $0, (%rsp)"] : []));
    return out;
  }
  private release(size: number): string[] { return size > 0 ? [`addq $${size}, %rsp`] : []; }
  private epilogue(): string[] {
    return [...this.a.savedIntegers.map((number, i) => `movq ${i * 8}(%rsp), ${integerName(number)}`), ...this.release(this.frame), ...(this.links ? ["popq %rbp"] : []), "ret"];
  }

  private slot(place: Extract<Place, { kind: "slot" }>): string { return `${this.pushed + (this.a.savedIntegers.length + place.index) * 8}(%rsp)`; }
  private isFloat(reg: Reg): boolean { return this.a.code.floats[reg]!; }
  private home(reg: Reg): string | null {
    const place = this.a.places[reg]!;
    return place.kind === "register" ? (this.isFloat(reg) ? floatName : integerName)(place.number) : null;
  }
  private move(to: string, from: string): string { return `${isFloatName(to) ? "movapd" : "movq"} ${from}, ${to}`; }

  /** Puts a value in `to`, without changing the flags. A double that is made again goes through rax. */
  private fetch(reg: Reg, to: string): void {
    const place = this.a.places[reg]!, home = this.home(reg);
    if (home) { if (home !== to) this.out(this.move(to, home)); }
    else if (place.kind === "slot") this.out(`${isFloatName(to) ? "movsd" : "movq"} ${this.slot(place)}, ${to}`);
    else if (place.kind === "again") this.make(place.by, to);
  }
  private make(i: Instruction, to: string): void {
    switch (i.op) {
      case "integer": this.out(moveBits(to, BigInt(i.value))); return;
      case "real": this.out(...moveReal(to, i.value)); return;
      case "loadModule": this.out(`movq ${this.symbols.module(i.module)}(%rip), ${to}`); return;
      case "text": this.out(`leaq ${this.symbols.text(i.value)}(%rip), ${to}`); return;
      default: throw new Error(`[emit] numeric: ${i.op} cannot be made again`);
    }
  }
  /** A register that holds the value. */
  private use(reg: Reg, scratch: 0 | 1 | 2): string {
    const home = this.home(reg);
    if (home) return home;
    const to = (this.isFloat(reg) ? FLOAT_SCRATCH : SCRATCH)[scratch];
    this.fetch(reg, to);
    return to;
  }
  /** The value as the source of an instruction: its place in the frame will do. */
  private source(reg: Reg, scratch: 0 | 1 | 2): string {
    const place = this.a.places[reg]!;
    return place.kind === "slot" ? this.slot(place) : this.use(reg, scratch);
  }
  /** The constant of a value that has no register, when an instruction can hold it. */
  private constant(reg: Reg): number | null {
    const place = this.a.places[reg]!;
    return place.kind === "again" && place.by.op === "integer" && isInt32(place.by.value) ? place.by.value : null;
  }
  private sourceOrConstant(reg: Reg, scratch: 0 | 1 | 2): string { const value = this.constant(reg); return value === null ? this.source(reg, scratch) : `$${value}`; }

  /** Where to write a result, then its way to the frame. */
  private write(reg: Reg, body: (to: string) => void): void {
    const place = this.a.places[reg]!, float = this.isFloat(reg), to = this.home(reg) ?? (float ? FLOAT_SCRATCH : SCRATCH)[0];
    body(to);
    if (place.kind === "slot") this.out(`${float ? "movsd" : "movq"} ${to}, ${this.slot(place)}`);
  }

  /** Values to registers, all at once. */
  private moves(list: readonly { readonly from: Reg; readonly to: string }[]): void {
    this.ordered(list.flatMap(({ from, to }) => { const home = this.home(from); return home ? [{ from: home, to }] : []; }));
    for (const { from, to } of list) if (!this.home(from)) this.fetch(from, to);
  }
  private ordered(moves: readonly { readonly from: string; readonly to: string }[]): void {
    for (const { from, to } of inOrder(moves, (register) => (isFloatName(register) ? SPARE : "%rax"))) this.out(this.move(to, from));
  }
  private params(): void {
    const pending: { from: string; to: string }[] = [];
    for (const i of this.a.code.list) {
      if (i.op !== "param" || i.def === null) continue;
      const from = (this.isFloat(i.def) ? floatName : integerName)(i.index), place = this.a.places[i.def]!, home = this.home(i.def);
      if (place.kind === "slot" && place.index >= 0) this.out(`${this.isFloat(i.def) ? "movsd" : "movq"} ${from}, ${this.slot(place)}`);
      if (home) pending.push({ from, to: home });
    }
    this.ordered(pending);
  }

  /** Compares, and says which codes mean the condition. */
  private flags(test: Test, uses: readonly Reg[], condition: Condition): Held {
    const a = this.use(uses[0]!, 0);
    if (test.kind === "float" || test.kind === "floatZero") {
      let b: string = FLOAT_SCRATCH[1];
      if (test.kind === "float") b = this.use(uses[1]!, 1); else this.out(`xorps ${b}, ${b}`);
      if (condition === "eq" || condition === "ne") {
        this.out(`ucomisd ${b}, ${a}`);
        return condition === "eq" ? { codes: ["e", "np"], all: true } : { codes: ["ne", "p"], all: false };
      }
      const known = FLOAT_CODES[condition];
      if (!known) throw new Error(`[emit] numeric: condition ${condition} between doubles`);
      this.out(known.swapped ? `ucomisd ${a}, ${b}` : `ucomisd ${b}, ${a}`);
      return { codes: [known.code], all: false };
    }
    if (test.kind === "integer") this.out(`cmpq ${this.sourceOrConstant(uses[1]!, 1)}, ${a}`);
    else if (test.kind === "mask") {
      if (test.value > 0 && isInt32(test.value)) this.out(`testl $${test.value}, ${low32(a)}`);
      else if (isInt32(test.value)) this.out(`testq $${test.value}, ${a}`);
      else this.out(moveBits("%r10", BigInt(test.value)), `testq %r10, ${a}`);
    } else this.out(test.value === 0 ? `testq ${a}, ${a}` : `cmpq $${test.value}, ${a}`);
    return { codes: [INTEGER_CODES[condition]], all: false };
  }
  private inputs(test: Test): number { return test.kind === "integer" || test.kind === "float" ? 2 : 1; }
  private jumpWhen({ codes, all }: Held, to: string): void {
    if (!all) { for (const code of codes) this.out(`j${code} ${to}`); return; }
    const skip = this.fresh(), last = codes[0]!;
    for (const code of codes.slice(1)) this.out(`j${NOT[code]} ${skip}`);
    this.out(`j${last} ${to}`, `${skip}:`);
  }

  private place(i: InstructionOf<"load" | "store">, base: string, index: string | null): string {
    if (index !== null) return `(${base},${index},${2 ** i.shift})`;
    return `${i.offset === 0 ? "" : i.offset}(${base})`;
  }

  private instruction(i: Instruction): void {
    if (i.def !== null && this.a.places[i.def]!.kind === "again" && this.a.code.again.get(i.def) === i) return;
    switch (i.op) {
      case "param": return;
      case "label": this.out(`${i.name}:`); return;
      case "jump": if (!this.follows(i.to)) this.out(`jmp ${i.to}`); return;
      case "branch": this.jumpWhen(this.flags(i.test, i.uses, i.condition), i.to); return;
      case "return":
        this.moves(i.uses.map((from) => ({ from, to: this.isFloat(from) ? "%xmm0" : "%rax" })));
        this.out(...this.epilogue());
        return;
      case "call": this.call(i); return;
      case "store": this.store(i); return;
      case "storeModule": this.out(`movq ${this.use(i.uses[0]!, 0)}, ${this.symbols.module(i.module)}(%rip)`); return;
      case "checkText": this.checkText(i); return;
      case "copy": {
        const from = i.uses[0]!, home = this.home(i.def!);
        if (home) this.fetch(from, home);
        else this.write(i.def!, (to) => this.fetch(from, to));
        return;
      }
      case "integer": case "real": case "loadModule": case "text": this.write(i.def!, (to) => this.make(i, to)); return;
      case "set": {
        const { codes, all } = this.flags(i.test, i.uses, i.condition), [first, second] = codes;
        this.out(`set${first} %al`);
        if (second) this.out(`set${second} %r10b`, `${all ? "andb" : "orb"} %r10b, %al`);
        this.write(i.def!, (to) => this.out(`movzbl %al, ${low32(to)}`));
        return;
      }
      case "select": this.select(i); return;
      case "load": this.load(i); return;
      default: this.operation(i);
    }
  }

  private select(i: InstructionOf<"select">): void {
    const used = this.inputs(i.test), yes = i.uses[used]!, no = i.uses[used + 1]!, held = this.flags(i.test, i.uses, i.condition);
    this.write(i.def!, (to) => {
      if (isFloatName(to)) {
        const done = this.fresh(), into = this.home(no) === to ? SPARE : to;
        this.fetch(yes, into);
        this.jumpWhen(held, done);
        this.fetch(no, into);
        this.out(`${done}:`);
        if (into !== to) this.out(this.move(to, into));
        return;
      }
      // Starts with the value that stands when no code of the list moves the other one in.
      const [first, other] = held.all ? [yes, no] : [no, yes], codes = held.all ? held.codes.map((code) => NOT[code]!) : held.codes;
      const into = this.home(other) === to && this.home(first) !== to ? "%rax" : to;
      this.fetch(first, into);
      const from = this.source(other, 1);
      for (const code of codes) this.out(`cmov${code}q ${from}, ${into}`);
      if (into !== to) this.out(this.move(to, into));
    });
  }

  private load(i: InstructionOf<"load">): void {
    const base = this.use(i.uses[0]!, 1), index = i.indexed ? this.use(i.uses[1]!, 2) : null, from = this.place(i, base, index);
    this.write(i.def!, (to) => {
      const { bytes, signed, float } = i.cell;
      if (float) { this.out(...(bytes === 8 ? [`movsd ${from}, ${to}`] : [`movss ${from}, ${to}`, `cvtss2sd ${to}, ${to}`])); return; }
      switch (bytes) {
        case 1: this.out(signed ? `movsbq ${from}, ${to}` : `movzbl ${from}, ${low32(to)}`); return;
        case 2: this.out(signed ? `movswq ${from}, ${to}` : `movzwl ${from}, ${low32(to)}`); return;
        case 4: this.out(signed ? `movslq ${from}, ${to}` : `movl ${from}, ${low32(to)}`); return;
        case 8: this.out(`movq ${from}, ${to}`);
      }
    });
  }
  private store(i: InstructionOf<"store">): void {
    const { bytes, float } = i.cell, constant = float ? null : this.constant(i.uses[0]!), value = constant === null ? this.use(i.uses[0]!, 0) : "";
    const base = this.use(i.uses[1]!, 1), index = i.indexed ? this.use(i.uses[2]!, 2) : null, to = this.place(i, base, index);
    if (float) { this.out(...(bytes === 8 ? [`movsd ${value}, ${to}`] : [`cvtsd2ss ${value}, ${SPARE}`, `movss ${SPARE}, ${to}`])); return; }
    const suffix = bytes === 1 ? "b" : bytes === 2 ? "w" : bytes === 4 ? "l" : "q";
    if (constant !== null) this.out(`mov${suffix} $${bytes === 1 ? constant & 255 : bytes === 2 ? constant & 65535 : constant}, ${to}`);
    else this.out(`mov${suffix} ${bytes === 8 ? value : part(value, bytes)}, ${to}`);
  }

  /** `to` = a op b, where the instruction writes over its second operand. */
  private overwrite(to: string, name: string, a: Reg, b: Reg, commutes: boolean): void {
    const float = isFloatName(to), constants = !float && name !== "imulq";
    let from = constants ? this.sourceOrConstant(b, 1) : this.source(b, 1);
    if (from === to && this.home(a) !== to) {
      if (commutes) { this.out(`${name} ${constants ? this.sourceOrConstant(a, 0) : this.source(a, 0)}, ${to}`); return; }
      const aside = float ? SPARE : "%r10";
      this.out(this.move(aside, from));
      from = aside;
    }
    this.fetch(a, to);
    this.out(`${name} ${from}, ${to}`);
  }

  private operation(i: Exclude<Instruction, InstructionOf<"param" | "label" | "jump" | "branch" | "return" | "call" | "store" | "storeModule" | "checkText" | "copy" | "integer" | "real" | "loadModule" | "text" | "set" | "select" | "load">>): void {
    const [a = -1, b = -1, c = -1] = i.uses;
    this.write(i.def!, (to) => {
      switch (i.op) {
        case "binary": this.binary(i.with, to, a, b); return;
        case "logicImmediate": this.logic(i, to, a); return;
        case "addImmediate": {
          const from = this.use(a, 0);
          this.out(from === to ? `addq $${i.value}, ${to}` : `leaq ${i.value}(${from}), ${to}`);
          return;
        }
        case "addShifted": {
          const base = this.use(a, 0);
          if (i.shift <= 3) { this.out(`leaq (${base},${this.use(b, 1)},${2 ** i.shift}), ${to}`); return; }
          this.fetch(b, "%r10");
          this.out(`shlq $${i.shift}, %r10`, `leaq (${base},%r10), ${to}`);
          return;
        }
        case "multiplyAdd": {
          this.fetch(a, "%r11");
          this.out(`imulq ${this.source(b, 1)}, %r11`);
          const into = to === "%r11" ? "%rax" : to;
          this.fetch(c, into);
          this.out(`${i.subtract ? "subq" : "addq"} %r11, ${into}`);
          if (into !== to) this.out(this.move(to, into));
          return;
        }
        case "unary":
          if (i.with === "sxtw") { this.out(`movslq ${low32(this.use(a, 0))}, ${to}`); return; }
          this.fetch(a, to);
          this.out(`${i.with === "neg" ? "negq" : "notq"} ${to}`);
          return;
        case "shift": this.fetch(a, to); this.out(`${SHIFTS[i.with]!.name} $${i.by}, ${to}`); return;
        case "field": this.field(i, to, a); return;
        case "floatBinary": this.floatBinary(i.with, to, a, b); return;
        case "floatUnary": this.floatUnary(i, to, a); return;
        case "toFloat": this.out(...toDouble(this.source(a, 0), to)); return;
        case "toInteger": this.toInteger(to, this.use(a, 0)); return;
        case "toInt32": this.toInt32(to, this.use(a, 0)); return;
        case "unbox": this.unbox(to, this.use(a, 0), i.checked); return;
        case "box": this.box(to, this.use(a, 0)); return;
      }
    });
  }

  private binary(op: IntegerOp, to: string, a: Reg, b: Reg): void {
    const plain = PLAIN[op], shift = SHIFTS[op];
    if (plain) {
      const left = this.home(a), right = this.home(b);
      if (op === "add" && left && right && left !== to && right !== to) this.out(`leaq (${left},${right}), ${to}`);
      else this.overwrite(to, plain.name, a, b, plain.commutes);
      return;
    }
    if (op === "sdiv") { this.divide(to, a, b); return; }
    if (!shift) throw new Error(`[emit] numeric: operation ${op}`);
    // The count goes in cl; the value of rcx waits in r10.
    this.fetch(a, "%rax");
    this.out("movq %rcx, %r10");
    this.fetch(b, "%rcx");
    this.out(`${shift.name} %cl, ${shift.word ? "%eax" : "%rax"}`, "movq %r10, %rcx");
    this.out(!shift.word ? `movq %rax, ${to}` : op === "ushrWord" ? `movl %eax, ${low32(to)}` : `movslq %eax, ${to}`);
  }
  /** Truncated quotient; 0 when the divisor is 0. Numbers that fit take the 32-bit division, several times faster. */
  private divide(to: string, a: Reg, b: Reg): void {
    const made = this.a.code.again.get(b), known = made?.op === "integer" && made.value !== 0;
    const wide = this.fresh(), done = this.fresh(), zero = this.fresh(), opposite = this.fresh();
    this.fetch(b, "%r11");
    this.fetch(a, "%rax");
    this.out("movq %rdx, %r10", ...(known ? [] : ["testq %r11, %r11", `je ${zero}`]), "movq %rax, %rdx", "orq %r11, %rdx", "shrq $32, %rdx", `jne ${wide}`, "divl %r11d", `${done}:`, "movq %r10, %rdx", `movq %rax, ${to}`);
    // The lowest number by -1 is a trap for the instruction.
    this.cold.push(`${wide}:`, "cmpq $-1, %r11", `je ${opposite}`, "cqto", "idivq %r11", `jmp ${done}`, `${opposite}:`, "negq %rax", `jmp ${done}`);
    if (!known) this.cold.push(`${zero}:`, "movl $0, %eax", `jmp ${done}`);
  }
  private logic(i: InstructionOf<"logicImmediate">, to: string, a: Reg): void {
    if (i.with === "and" && (i.value === 0xff || i.value === 0xffff || i.value === 0xffffffff)) {
      const from = this.use(a, 0);
      this.out(i.value === 0xff ? `movzbl ${low8(from)}, ${low32(to)}` : i.value === 0xffff ? `movzwl ${part(from, 2)}, ${low32(to)}` : `movl ${low32(from)}, ${low32(to)}`);
      return;
    }
    const name = i.with === "and" ? "andq" : i.with === "orr" ? "orq" : "xorq";
    this.fetch(a, to);
    if (isInt32(i.value)) this.out(`${name} $${i.value}, ${to}`);
    else this.out(moveBits("%r10", BigInt(i.value)), `${name} %r10, ${to}`);
  }
  private field({ with: kind, low, width }: InstructionOf<"field">, to: string, a: Reg): void {
    const word = low + width === 32;
    if (word) {
      const from = low32(this.use(a, 0));
      if (kind === "sbfx") this.out(`movslq ${from}, ${to}`, ...(low > 0 ? [`sarq $${low}, ${to}`] : []));
      else if (kind === "ubfx") this.out(`movl ${from}, ${low32(to)}`, ...(low > 0 ? [`shrl $${low}, ${low32(to)}`] : []));
      else this.out(`movl ${from}, ${low32(to)}`, ...(low > 0 ? [`shll $${low}, ${low32(to)}`] : []), `movslq ${low32(to)}, ${to}`);
      return;
    }
    if (kind === "ubfx" && low === 0 && width < 32) { this.fetch(a, to); this.out(`andl $${2 ** width - 1}, ${low32(to)}`); return; }
    const left = kind === "sbfiz" ? 64 - width : 64 - low - width, right = kind === "sbfiz" ? left - low : 64 - width;
    this.fetch(a, to);
    if (left > 0) this.out(`shlq $${left}, ${to}`);
    if (right > 0) this.out(`${kind === "ubfx" ? "shrq" : "sarq"} $${right}, ${to}`);
  }

  private floatBinary(op: FloatOp, to: string, a: Reg, b: Reg): void {
    const plain = FLOAT_PLAIN[op];
    if (plain) { this.overwrite(to, plain.name, a, b, plain.commutes); return; }
    // The instruction gives its first operand for a NaN and for two zeros: both orders together hold the answer.
    const left = this.use(a, 0), right = this.use(b, 1), name = op === "fmin" ? "minsd" : "maxsd", other = FLOAT_SCRATCH[2];
    this.out(`movapd ${left}, ${SPARE}`, `${name} ${right}, ${SPARE}`, `movapd ${right}, ${other}`, `${name} ${left}, ${other}`);
    if (op === "fmin") this.out(`orpd ${other}, ${SPARE}`);
    else this.out(`xorpd ${SPARE}, ${other}`, `orpd ${other}, ${SPARE}`, `subsd ${other}, ${SPARE}`);
    this.out(this.move(to, SPARE));
  }
  private floatUnary(i: InstructionOf<"floatUnary">, to: string, a: Reg): void {
    switch (i.with) {
      case "fsqrt": this.out(`sqrtsd ${this.use(a, 0)}, ${to}`); return;
      case "frintm": this.out(`roundsd $1, ${this.use(a, 0)}, ${to}`); return;
      case "frintp": this.out(`roundsd $2, ${this.use(a, 0)}, ${to}`); return;
      case "frintz": this.out(`roundsd $3, ${this.use(a, 0)}, ${to}`); return;
      case "fneg": case "fabs":
        this.fetch(a, to);
        this.out(`pcmpeqd ${SPARE}, ${SPARE}`, ...(i.with === "fneg" ? [`psllq $63, ${SPARE}`, `xorpd ${SPARE}, ${to}`] : [`psrlq $1, ${SPARE}`, `andpd ${SPARE}, ${to}`]));
    }
  }

  /** The instruction gives the lowest integer for everything it cannot convert. */
  private toInteger(to: string, a: string): void {
    const slow = this.fresh(), nan = this.fresh(), done = this.fresh();
    this.out(`cvttsd2siq ${a}, ${to}`, `cmpq $1, ${to}`, `jo ${slow}`, `${done}:`);
    this.cold.push(
      `${slow}:`, `xorps ${SPARE}, ${SPARE}`, `ucomisd ${SPARE}, ${a}`, `jp ${nan}`, `jb ${done}`, moveBits(to, 2n ** 63n - 1n), `jmp ${done}`,
      `${nan}:`, `movl $0, ${low32(to)}`, `jmp ${done}`,
    );
  }
  /** From 2^63 on, the low word is that of the mantissa moved left by the exponent. */
  private toInt32(to: string, a: string): void {
    const slow = this.fresh(), done = this.fresh(), none = this.fresh(), positive = this.fresh();
    this.out(`cvttsd2siq ${a}, ${to}`, `cmpq $1, ${to}`, `jo ${slow}`, `${done}:`, `movslq ${low32(to)}, ${to}`);
    this.cold.push(
      `${slow}:`, `movq ${a}, %rax`, "movq %rcx, %r10", "movq %rax, %rcx", "shrq $52, %rcx", "andl $2047, %ecx", "subl $1075, %ecx", "cmpl $31, %ecx", `ja ${none}`,
      "movq %rax, %r11", "shll %cl, %eax", "testq %r11, %r11", `jns ${positive}`, "negl %eax", `${positive}:`, "movq %r10, %rcx", `movl %eax, ${low32(to)}`, `jmp ${done}`,
      `${none}:`, "movl $0, %eax", `jmp ${positive}`,
    );
  }

  private unbox(to: string, value: string, checked: boolean): void {
    const slow = this.fresh(), done = this.fresh(), address = this.fresh(), number = this.fresh();
    this.out(`testb $1, ${low8(value)}`, `je ${slow}`, `movq ${value}, %rax`, `sarq $${TAG_SHIFT}, %rax`, ...toDouble("%rax", to), `${done}:`);
    this.cold.push(`${slow}:`, ...(checked ? checkKind(value, KIND_ADDRESS, number) : []));
    if (checked) this.cold.push(...(value === "%rdi" ? [] : [`movq ${value}, %rdi`]), `call ${this.symbols.doubleFromValue}`, "ud2", `${number}:`);
    this.cold.push(...unboxHeap(to, value, () => this.fresh(), done), `jmp ${done}`);
  }

  private box(to: string, value: string): void {
    const slow = this.fresh(), done = this.fresh();
    this.out(
      `cvttsd2siq ${value}, %rax`, ...toDouble("%rax", SPARE), `movq ${SPARE}, %r10`, `movq ${value}, %r11`, "cmpq %r10, %r11", `jne ${slow}`,
      "movq %rax, %r10", "shlq $10, %r10", "sarq $10, %r10", "cmpq %rax, %r10", `jne ${slow}`, `leaq 1(,%rax,${2 ** TAG_SHIFT}), ${to}`, `${done}:`,
    );
    const live = this.a.liveAcross(this.at).map((reg) => this.home(reg)!), size = Math.ceil(live.length / 2) * 16;
    const name = (register: string): string => (isFloatName(register) ? "movsd" : "movq");
    this.cold.push(
      `${slow}:`, ...this.reserve(size), ...live.map((register, i) => `${name(register)} ${register}, ${i * 8}(%rsp)`), ...(value === "%xmm0" ? [] : [`movapd ${value}, %xmm0`]),
      `call ${this.symbols.numberFromDouble}`, ...live.map((register, i) => `${name(register)} ${i * 8}(%rsp), ${register}`), ...this.release(size), `movq %rax, ${to}`, `jmp ${done}`,
    );
  }

  /** Anything but a string goes to the general version of the operation, which throws. */
  private checkText(i: InstructionOf<"checkText">): void {
    const text = this.use(i.uses[0]!, 0), cold = this.fresh();
    this.out(...checkKind(text, KIND_STRING, cold));
    this.cold.push(
      `${cold}:`, ...(text === "%rsi" ? [] : [`movq ${text}, %rsi`]), `movl $${VALUE.undefined}, %edi`, "movl $1, %edx",
      `call ${i.of === "length" ? this.symbols.textLength : this.symbols.textByte}`, "ud2",
    );
  }

  private follows(name: string): boolean {
    const { list } = this.a.code;
    for (let at = this.at + 1; at < list.length; at++) {
      const i = list[at]!;
      if (i.op !== "label") return false;
      if (i.name === name) return true;
    }
    return false;
  }
  private callOutside(i: InstructionOf<"call">, reals: readonly number[]): void {
    const { generalArguments } = X86_64_REGISTERS, size = Math.ceil(Math.max(0, i.uses.length - generalArguments) / 2) * 16, list: { from: Reg; to: string }[] = [];
    this.out(...this.reserve(size));
    this.pushed = size;
    i.uses.forEach((from, at) => {
      const index = argumentIndex(reals, at, generalArguments);
      if (index === null) this.out(`movq ${this.use(from, 0)}, ${(at - generalArguments) * 8}(%rsp)`);
      else list.push({ from, to: (reals.includes(at) ? floatName : integerName)(index) });
    });
    this.moves(list);
    this.pushed = 0;
    this.out(`movl $${VALUE.null}, %edi`, `call ${this.symbols.outside(i.callee)}`, ...this.release(size));
  }
  private call(i: InstructionOf<"call">): void {
    let integers = i.first, reals = 0;
    if (i.outside) this.callOutside(i, i.outside);
    else {
      this.moves(i.uses.map((from) => ({ from, to: this.isFloat(from) ? floatName(reals++) : integerName(integers++) })));
      this.out(...(i.host ? this.symbols.host(this.fresh(), i.callee, i.uses.length) : [`call ${this.symbols.function(i.callee)}`]));
    }
    if (i.def !== null) this.write(i.def, (to) => { const from = this.isFloat(i.def!) ? "%xmm0" : "%rax"; if (to !== from) this.out(this.move(to, from)); });
  }
}

/** Goes to `fail` unless `value` is a heap object of that kind. */
export function checkKind(value: string, kind: number, fail: string): string[] {
  return [`testb $7, ${low8(value)}`, `jne ${fail}`, `testq ${value}, ${value}`, `je ${fail}`, `cmpq $${kind}, (${value})`, `jne ${fail}`];
}
/** The double of a number that is not a tagged integer, or NaN; ends at `done` or right after. Changes rax. */
export function unboxHeap(to: string, value: string, fresh: () => string, done: string): string[] {
  const special = fresh();
  return [
    `testb $7, ${low8(value)}`, `jne ${special}`, `testq ${value}, ${value}`, `je ${special}`, `movsd ${NUMBER_PAYLOAD}(${value}), ${to}`, `jmp ${done}`,
    `${special}:`, ...moveReal(to, NaN), `cmpq $${VALUE.infinity}, ${value}`, `jb ${done}`, ...moveReal(to, Infinity), `je ${done}`, ...moveReal(to, -Infinity),
  ];
}

/** The instructions of the function, without its label. */
export function emitFunction(prefix: string, allocation: Allocation, symbols: Symbols): string[] {
  return new Emission(prefix, allocation, symbols).run();
}
