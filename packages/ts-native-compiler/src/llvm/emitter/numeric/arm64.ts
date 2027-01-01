/**
 * Text of ARM64 functions from allocated code, and the moves the calling convention needs.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Decides nothing about values: `code.ts` chose the operations and `registers.ts` the registers.
 */
import { VALUE } from "./tree.ts";
import { isFloatImmediate, TAG_SHIFT, type Condition, type Instruction, type InstructionOf, type Reg, type Test } from "./code.ts";
import { hexBits, inOrder, KIND_ADDRESS, KIND_STRING, NUMBER_PAYLOAD, type RegisterFile, type Symbols } from "./machine.ts";
import { argumentIndex, type Allocation, type Place } from "./registers.ts";

const span = (from: number, to: number): readonly number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** x15..x17 and d26..d31 are left for the emission of one instruction; x18 belongs to the platform. */
export const ARM64_REGISTERS: RegisterFile = {
  integerCaller: span(0, 14), integerCallee: span(19, 28), floatCaller: [...span(0, 7), ...span(16, 25)], floatCallee: span(8, 15),
  integerArguments: 15, floatArguments: 8, generalArguments: 7, integerResult: 0,
};

const w = (x: string): string => `w${x.slice(1)}`;
/** Loads a 64-bit pattern. */
export function moveBits(to: string, bits: bigint): string[] {
  const parts = [0n, 16n, 32n, 48n].map((shift) => Number((bits >> shift) & 0xffffn)), ones = parts.filter((p) => p === 0xffff).length, zeros = parts.filter((p) => p === 0).length;
  const inverted = ones > zeros, blank = inverted ? 0xffff : 0, out: string[] = [];
  parts.forEach((part, i) => {
    if (part === blank) return;
    const shift = i === 0 ? "" : `, lsl #${i * 16}`;
    if (out.length > 0) out.push(`movk ${to}, #${part}${shift}`);
    else out.push(inverted ? `movn ${to}, #${part ^ 0xffff}${shift}` : `movz ${to}, #${part}${shift}`);
  });
  return out.length > 0 ? out : [inverted ? `movn ${to}, #0` : `movz ${to}, #0`];
}
export function addressOf(symbols: Symbols, label: string): { readonly page: string; readonly low: string } {
  return symbols.macho ? { page: `${label}@PAGE`, low: `${label}@PAGEOFF` } : { page: label, low: `:lo12:${label}` };
}
export function addImmediate(to: string, from: string, value: number): string {
  const size = Math.abs(value), op = value < 0 ? "sub" : "add";
  return size < 4096 ? `${op} ${to}, ${from}, #${size}` : `${op} ${to}, ${from}, #${size / 4096}, lsl #12`;
}
/** Moves sp by a multiple of 16. */
function moveStack(by: number): string[] {
  const size = Math.abs(by), op = by < 0 ? "sub" : "add", out: string[] = [];
  if (size >= 4096) out.push(`${op} sp, sp, #${Math.floor(size / 4096)}, lsl #12`);
  if (size % 4096 > 0) out.push(`${op} sp, sp, #${size % 4096}`);
  return out;
}

const SCRATCH = ["x15", "x16", "x17"] as const, FLOAT_SCRATCH = ["d26", "d27", "d28", "d29"] as const;

class Emission {
  private readonly lines: string[] = [];
  /** Rare paths, after the function. */
  private readonly cold: string[] = [];
  private readonly frame: number;
  private readonly slotBase: number;
  private readonly links: boolean;
  private at = 0;
  private next = 0;

  constructor(private readonly prefix: string, private readonly a: Allocation, private readonly symbols: Symbols) {
    const saved = a.savedIntegers.length + a.savedFloats.length;
    this.slotBase = saved * 8;
    this.frame = Math.ceil((saved + a.slots) / 2) * 16;
    this.links = a.code.list.some((i) => i.op === "call" || i.op === "box" || i.op === "checkText");
  }

  run(): string[] {
    this.prologue();
    this.params();
    const { list } = this.a.code;
    for (this.at = 0; this.at < list.length; this.at++) this.instruction(list[this.at]!);
    return [...this.lines, ...this.cold];
  }

  private out(...lines: string[]): void { this.lines.push(...lines); }
  private fresh(): string { this.next += 1; return `.L_num_${this.prefix}_c${this.next}`; }

  private savedPairs(op: "stp" | "ldp"): string[] {
    const single = op === "stp" ? "str" : "ldr", out: string[] = [];
    let at = 0;
    for (const names of [this.a.savedIntegers.map((n) => `x${n}`), this.a.savedFloats.map((n) => `d${n}`)]) {
      for (let i = 0; i < names.length; i += 2) {
        const second = names[i + 1];
        out.push(second ? `${op} ${names[i]}, ${second}, [sp, #${at}]` : `${single} ${names[i]}, [sp, #${at}]`);
        at += second ? 16 : 8;
      }
    }
    return out;
  }
  private prologue(): void {
    if (this.links) this.out("stp x29, x30, [sp, #-16]!", "mov x29, sp");
    this.out(...moveStack(-this.frame), ...this.savedPairs("stp"));
  }
  private epilogue(): string[] { return [...this.savedPairs("ldp"), ...moveStack(this.frame), ...(this.links ? ["ldp x29, x30, [sp], #16"] : []), "ret"]; }

  /** Bytes of arguments on the stack, below the frame. */
  private pushed = 0;
  private slot(place: Extract<Place, { kind: "slot" }>): string { return `[sp, #${this.pushed + this.slotBase + place.index * 8}]`; }
  private isFloat(reg: Reg): boolean { return this.a.code.floats[reg]!; }
  private home(reg: Reg): string | null {
    const place = this.a.places[reg]!;
    return place.kind === "register" ? `${this.isFloat(reg) ? "d" : "x"}${place.number}` : null;
  }
  /** Brings a value that lives in no register into `to`. */
  private bring(reg: Reg, to: string): void {
    const place = this.a.places[reg]!;
    if (place.kind === "slot") this.out(`ldr ${to}, ${this.slot(place)}`);
    else if (place.kind === "again") this.make(place.by, to);
  }
  private make(i: Instruction, to: string): void {
    switch (i.op) {
      case "integer": this.out(...moveBits(to, BigInt.asUintN(64, BigInt(i.value)))); return;
      case "real": {
        if (Object.is(i.value, 0)) { this.out(`fmov ${to}, xzr`); return; }
        if (isFloatImmediate(i.value)) { this.out(`fmov ${to}, #${i.value}`); return; }
        this.out(...moveBits("x17", hexBits(i.value)), `fmov ${to}, x17`);
        return;
      }
      case "loadModule": {
        const { page, low } = addressOf(this.symbols, this.symbols.module(i.module));
        this.out(`adrp ${to}, ${page}`, `ldr ${to}, [${to}, ${low}]`);
        return;
      }
      case "text": {
        const { page, low } = addressOf(this.symbols, this.symbols.text(i.value));
        this.out(`adrp ${to}, ${page}`, `add ${to}, ${to}, ${low}`);
        return;
      }
      default: throw new Error(`[emit] numeric: ${i.op} cannot be made again`);
    }
  }
  private use(reg: Reg, scratch: number): string {
    const home = this.home(reg);
    if (home) return home;
    const to = this.isFloat(reg) ? FLOAT_SCRATCH[scratch]! : SCRATCH[scratch]!;
    this.bring(reg, to);
    return to;
  }
  /** Where to write a result, then its way to the frame. */
  private write(reg: Reg, body: (to: string) => void): void {
    const place = this.a.places[reg]!;
    const to = this.home(reg) ?? (this.isFloat(reg) ? FLOAT_SCRATCH[0] : SCRATCH[0]);
    body(to);
    if (place.kind === "slot") this.out(`str ${to}, ${this.slot(place)}`);
  }

  /** Values to registers, all at once. */
  private moves(list: readonly { readonly from: Reg; readonly to: string }[]): void {
    this.ordered(list.flatMap(({ from, to }) => { const home = this.home(from); return home ? [{ from: home, to }] : []; }));
    for (const { from, to } of list) if (!this.home(from)) this.bring(from, to);
  }
  private ordered(moves: readonly { readonly from: string; readonly to: string }[]): void {
    for (const { from, to } of inOrder(moves, (register) => (register.startsWith("d") ? "d31" : "x16"))) this.out(this.move(to, from));
  }
  private move(to: string, from: string): string { return `${to.startsWith("d") ? "fmov" : "mov"} ${to}, ${from}`; }

  private params(): void {
    const pending: { from: string; to: string }[] = [];
    for (const i of this.a.code.list) {
      if (i.op !== "param" || i.def === null) continue;
      const from = `${this.isFloat(i.def) ? "d" : "x"}${i.index}`, place = this.a.places[i.def]!, home = this.home(i.def);
      if (place.kind === "slot" && place.index >= 0) this.out(`str ${from}, ${this.slot(place)}`);
      if (home) pending.push({ from, to: home });
    }
    this.ordered(pending);
  }

  private flags(test: Test, uses: readonly Reg[]): void {
    const a = this.use(uses[0]!, 0);
    switch (test.kind) {
      case "integer": this.out(`cmp ${a}, ${this.use(uses[1]!, 1)}`); return;
      case "float": this.out(`fcmp ${a}, ${this.use(uses[1]!, 1)}`); return;
      case "floatZero": this.out(`fcmp ${a}, #0.0`); return;
      case "mask": this.out(`tst ${a}, #${test.value}`); return;
      case "immediate": {
        const size = Math.abs(test.value), op = test.value < 0 ? "cmn" : "cmp";
        this.out(size < 4096 ? `${op} ${a}, #${size}` : `${op} ${a}, #${size / 4096}, lsl #12`);
      }
    }
  }
  private inputs(test: Test): number { return test.kind === "integer" || test.kind === "float" ? 2 : 1; }

  private place(i: InstructionOf<"load" | "store">, base: string, index: string | null): string {
    if (index !== null) return `[${base}, ${index}${i.shift > 0 ? `, lsl #${i.shift}` : ""}]`;
    return i.offset === 0 ? `[${base}]` : `[${base}, #${i.offset}]`;
  }

  private instruction(i: Instruction): void {
    if (i.def !== null && this.a.places[i.def]!.kind === "again" && this.a.code.again.get(i.def) === i) return;
    switch (i.op) {
      case "param": return;
      case "label": this.out(`${i.name}:`); return;
      case "jump": this.jump(i); return;
      case "branch": this.branch(i); return;
      case "return": this.returns(i); return;
      case "call": this.call(i); return;
      case "store": this.store(i); return;
      case "storeModule": {
        const value = this.use(i.uses[0]!, 0), { page, low } = addressOf(this.symbols, this.symbols.module(i.module));
        this.out(`adrp x16, ${page}`, `str ${value}, [x16, ${low}]`);
        return;
      }
      case "checkText": this.checkText(i); return;
      case "copy": {
        const from = i.uses[0]!, home = this.home(i.def!);
        if (home && !this.home(from)) this.bring(from, home);
        else this.write(i.def!, (to) => { const source = this.use(from, 0); if (source !== to) this.out(this.move(to, source)); });
        return;
      }
      case "integer": case "real": case "loadModule": case "text": this.write(i.def!, (to) => this.make(i, to)); return;
      case "set":
        this.flags(i.test, i.uses);
        this.write(i.def!, (to) => this.out(`cset ${to}, ${i.condition}`));
        return;
      case "select": {
        const used = this.inputs(i.test);
        this.flags(i.test, i.uses);
        this.write(i.def!, (to) => {
          const yes = this.use(i.uses[used]!, 1), no = this.use(i.uses[used + 1]!, 2);
          this.out(`${to.startsWith("d") ? "fcsel" : "csel"} ${to}, ${yes}, ${no}, ${i.condition}`);
        });
        return;
      }
      case "load": {
        const base = this.use(i.uses[0]!, 1), index = i.indexed ? this.use(i.uses[1]!, 2) : null, from = this.place(i, base, index);
        this.write(i.def!, (to) => {
          const { bytes, signed, float } = i.cell;
          if (float) { if (bytes === 8) this.out(`ldr ${to}, ${from}`); else this.out(`ldr s31, ${from}`, `fcvt ${to}, s31`); return; }
          switch (bytes) {
            case 1: this.out(signed ? `ldrsb ${to}, ${from}` : `ldrb ${w(to)}, ${from}`); return;
            case 2: this.out(signed ? `ldrsh ${to}, ${from}` : `ldrh ${w(to)}, ${from}`); return;
            case 4: this.out(signed ? `ldrsw ${to}, ${from}` : `ldr ${w(to)}, ${from}`); return;
            case 8: this.out(`ldr ${to}, ${from}`);
          }
        });
        return;
      }
      default: this.operation(i);
    }
  }

  private operation(i: Exclude<Instruction, InstructionOf<"param" | "label" | "jump" | "branch" | "return" | "call" | "store" | "storeModule" | "checkText" | "copy" | "integer" | "real" | "loadModule" | "text" | "set" | "select" | "load">>): void {
    const [a = "", b = "", c = ""] = i.uses.map((reg, at) => this.use(reg, at));
    this.write(i.def!, (to) => {
      switch (i.op) {
        case "binary": switch (i.with) {
          case "shlWord": this.out(`lsl ${w(to)}, ${w(a)}, ${w(b)}`, `sxtw ${to}, ${w(to)}`); return;
          case "shrWord": this.out(`asr ${w(to)}, ${w(a)}, ${w(b)}`, `sxtw ${to}, ${w(to)}`); return;
          case "ushrWord": this.out(`lsr ${w(to)}, ${w(a)}, ${w(b)}`); return;
          default: this.out(`${i.with} ${to}, ${a}, ${b}`); return;
        }
        case "logicImmediate": this.out(`${i.with} ${to}, ${a}, #0x${BigInt.asUintN(64, BigInt(i.value)).toString(16)}`); return;
        case "addImmediate": this.out(addImmediate(to, a, i.value)); return;
        case "addShifted": this.out(`add ${to}, ${a}, ${b}, lsl #${i.shift}`); return;
        case "multiplyAdd": this.out(`${i.subtract ? "msub" : "madd"} ${to}, ${a}, ${b}, ${c}`); return;
        case "unary": this.out(i.with === "sxtw" ? `sxtw ${to}, ${w(a)}` : `${i.with} ${to}, ${a}`); return;
        case "shift": this.out(`${i.with} ${to}, ${a}, #${i.by}`); return;
        case "field": this.out(`${i.with} ${to}, ${a}, #${i.low}, #${i.width}`); return;
        case "floatBinary": this.out(`${i.with} ${to}, ${a}, ${b}`); return;
        case "floatUnary": this.out(`${i.with} ${to}, ${a}`); return;
        case "toFloat": this.out(`scvtf ${to}, ${a}`); return;
        case "toInteger": this.out(`fcvtzs ${to}, ${a}`); return;
        case "toInt32": this.toInt32(to, a); return;
        case "unbox": this.unbox(to, a, i.checked); return;
        case "box": this.box(to, a); return;
      }
    });
  }

  /** The conversion saturates outside 64 bits; there the fraction of a / 2^32 has the low word. */
  private toInt32(to: string, a: string): void {
    const slow = this.fresh(), done = this.fresh();
    this.out(`fcvtzs ${to}, ${a}`, `cmp ${to}, #1`, `ccmn ${to}, #1, #1, vc`, `b.vs ${slow}`, `${done}:`, `sxtw ${to}, ${w(to)}`);
    this.cold.push(
      `${slow}:`, ...moveBits("x17", hexBits(2 ** -32)), "fmov d31, x17", `fmul d30, ${a}, d31`, "frintm d31, d30", "fsub d30, d30, d31",
      `fcvtzu ${to}, d30, #32`, `b ${done}`,
    );
  }

  private unbox(to: string, value: string, checked: boolean): void {
    const slow = this.fresh(), done = this.fresh(), special = this.fresh(), address = this.fresh();
    this.out(`tst ${value}, #1`, `b.eq ${slow}`, `asr x17, ${value}, #${TAG_SHIFT}`, `scvtf ${to}, x17`, `${done}:`);
    this.cold.push(
      `${slow}:`, `tst ${value}, #7`, `b.ne ${special}`, `cbz ${value}, ${special}`, ...(checked ? [`ldr x17, [${value}]`, `cmp x17, #${KIND_ADDRESS}`, `b.eq ${address}`] : []),
      `ldr ${to}, [${value}, #${NUMBER_PAYLOAD}]`, `b ${done}`,
      `${special}:`, ...moveBits("x17", hexBits(NaN)), `fmov ${to}, x17`,
      `cmp ${value}, #${VALUE.infinity}`, `b.lo ${done}`, ...moveBits("x17", hexBits(Infinity)), `fmov ${to}, x17`, `b.eq ${done}`, `fneg ${to}, ${to}`, `b ${done}`,
      ...(checked ? [`${address}:`, ...(value === "x0" ? [] : [`mov x0, ${value}`]), `bl ${this.symbols.doubleFromValue}`, "brk #1"] : []),
    );
  }

  private box(to: string, value: string): void {
    const slow = this.fresh(), done = this.fresh();
    this.out(
      `fcvtzs x16, ${value}`, "scvtf d31, x16", "fmov x17, d31", `fmov x15, ${value}`, "cmp x17, x15", `b.ne ${slow}`,
      "sbfx x17, x16, #0, #54", "cmp x17, x16", `b.ne ${slow}`, `lsl ${to}, x16, #${TAG_SHIFT}`, `add ${to}, ${to}, #1`, `${done}:`,
    );
    const live = this.a.liveAcross(this.at).map((reg) => this.home(reg)!), size = Math.ceil(live.length / 2) * 16;
    const each = (op: "str" | "ldr"): string[] => live.map((name, i) => `${op} ${name}, [sp, #${i * 8}]`);
    this.cold.push(
      `${slow}:`, ...moveStack(-size), ...each("str"), ...(value === "d0" ? [] : [`fmov d0, ${value}`]), `bl ${this.symbols.numberFromDouble}`,
      "mov x16, x0", ...each("ldr"), ...moveStack(size), `mov ${to}, x16`, `b ${done}`,
    );
  }

  /** Anything but a string goes to the general version of the operation, which throws. */
  private checkText(i: InstructionOf<"checkText">): void {
    const text = this.use(i.uses[0]!, 0), cold = this.fresh();
    this.out(`tst ${text}, #7`, `b.ne ${cold}`, `cbz ${text}, ${cold}`, `ldr x16, [${text}]`, `cmp x16, #${KIND_STRING}`, `b.ne ${cold}`);
    this.cold.push(
      `${cold}:`, ...(text === "x1" ? [] : [`mov x1, ${text}`]), `mov x0, #${VALUE.undefined}`, "mov x2, #1",
      `bl ${i.of === "length" ? this.symbols.textLength : this.symbols.textByte}`, "brk #1",
    );
  }

  private store(i: InstructionOf<"store">): void {
    const value = this.use(i.uses[0]!, 0), base = this.use(i.uses[1]!, 1), index = i.indexed ? this.use(i.uses[2]!, 2) : null, to = this.place(i, base, index);
    const { bytes, float } = i.cell;
    if (float) { if (bytes === 8) this.out(`str ${value}, ${to}`); else this.out(`fcvt s31, ${value}`, `str s31, ${to}`); return; }
    this.out(bytes === 8 ? `str ${value}, ${to}` : `${bytes === 1 ? "strb" : bytes === 2 ? "strh" : "str"} ${w(value)}, ${to}`);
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
  private jump(i: InstructionOf<"jump">): void { if (!this.follows(i.to)) this.out(`b ${i.to}`); }
  private branch(i: InstructionOf<"branch">): void {
    const zero: Condition | null = i.test.kind === "immediate" && i.test.value === 0 && (i.condition === "eq" || i.condition === "ne") ? i.condition : null;
    if (zero) { this.out(`${zero === "eq" ? "cbz" : "cbnz"} ${this.use(i.uses[0]!, 0)}, ${i.to}`); return; }
    this.flags(i.test, i.uses);
    this.out(`b.${i.condition} ${i.to}`);
  }
  private returns(i: InstructionOf<"return">): void {
    this.moves(i.uses.map((from) => ({ from, to: this.isFloat(from) ? "d0" : "x0" })));
    this.out(...this.epilogue());
  }
  private callOutside(i: InstructionOf<"call">, reals: readonly number[]): void {
    const { generalArguments } = ARM64_REGISTERS, size = Math.ceil(Math.max(0, i.uses.length - generalArguments) / 2) * 16, list: { from: Reg; to: string }[] = [];
    this.out(...moveStack(-size));
    this.pushed = size;
    i.uses.forEach((from, at) => {
      const index = argumentIndex(reals, at, generalArguments);
      if (index === null) this.out(`str ${this.use(from, 0)}, [sp, #${(at - generalArguments) * 8}]`);
      else list.push({ from, to: `${reals.includes(at) ? "d" : "x"}${index}` });
    });
    this.moves(list);
    this.pushed = 0;
    this.out(`mov x0, #${VALUE.null}`, `bl ${this.symbols.outside(i.callee)}`, ...moveStack(size));
  }
  private call(i: InstructionOf<"call">): void {
    let integers = i.first, reals = 0;
    if (i.outside) this.callOutside(i, i.outside);
    else {
      this.moves(i.uses.map((from) => ({ from, to: this.isFloat(from) ? `d${reals++}` : `x${integers++}` })));
      this.out(...(i.host ? this.symbols.host(this.fresh(), i.callee, i.uses.length) : [`bl ${this.symbols.function(i.callee)}`]));
    }
    if (i.def !== null) this.write(i.def, (to) => { const from = this.isFloat(i.def!) ? "d0" : "x0"; if (to !== from) this.out(this.move(to, from)); });
  }
}

/** The instructions of the function, without its label. */
export function emitFunction(prefix: string, allocation: Allocation, symbols: Symbols): string[] {
  return new Emission(prefix, allocation, symbols).run();
}
