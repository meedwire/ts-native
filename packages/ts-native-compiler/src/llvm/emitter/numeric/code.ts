/**
 * Straight machine-level code over unlimited registers, and the translation of the annotated tree into it.
 * Integers live in integer registers, everything else in floating-point ones; tags appear only at module variables.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows which operations the processor has, not which registers: see `registers.ts` and `machine.ts`.
 */
import { isWholeDivision, operandZeros } from "./analysis.ts";
import { Refusal } from "./build.ts";
import { isExactInteger, isInt32 } from "./range.ts";
import {
  children, rangeOf, VALUE, visitExpression, visitStatements, writesVariables,
  type CompareOp, type Expression, type ExpressionOf, type MathOp, type MemoryCell, type ModuleVariable, type NumericFunction, type Statement,
  type StatementOf, type Target, type Variable,
} from "./tree.ts";

export type Reg = number;
export type Condition = "eq" | "ne" | "lt" | "le" | "gt" | "ge" | "mi" | "pl" | "ls" | "hi" | "lo" | "hs";
export type IntegerOp = "add" | "sub" | "mul" | "sdiv" | "and" | "orr" | "eor" | "shlWord" | "shrWord" | "ushrWord" | "lsl" | "asr" | "lsr";
export type FloatOp = "fadd" | "fsub" | "fmul" | "fdiv" | "fmin" | "fmax";
export type FloatUnary = "fneg" | "fabs" | "fsqrt" | "frintm" | "frintp" | "frintz";
export type IntegerUnary = "neg" | "mvn" | "sxtw";

/** Sets the flags from `uses[0]` and, for `integer`/`float`, `uses[1]`. */
export type Test =
  | { readonly kind: "integer" } | { readonly kind: "float" } | { readonly kind: "floatZero" }
  | { readonly kind: "immediate"; readonly value: number } | { readonly kind: "mask"; readonly value: number };

interface Shape {
  readonly def: Reg | null;
  readonly uses: readonly Reg[];
  /** Kept alive up to here without being read: owners of a derived pointer. */
  readonly keeps?: readonly Reg[];
}
export type Instruction = Shape & (
  | { readonly op: "param"; readonly index: number }
  | { readonly op: "integer"; readonly value: number }
  | { readonly op: "real"; readonly value: number }
  | { readonly op: "copy" }
  | { readonly op: "binary"; readonly with: IntegerOp }
  | { readonly op: "logicImmediate"; readonly with: "and" | "orr" | "eor"; readonly value: number }
  | { readonly op: "addImmediate"; readonly value: number }
  | { readonly op: "addShifted"; readonly shift: number }
  /** uses[0] * uses[1] + uses[2], or uses[2] - uses[0] * uses[1]. */
  | { readonly op: "multiplyAdd"; readonly subtract: boolean }
  | { readonly op: "unary"; readonly with: IntegerUnary }
  | { readonly op: "shift"; readonly with: "lsl" | "asr" | "lsr"; readonly by: number }
  | { readonly op: "field"; readonly with: "sbfx" | "ubfx" | "sbfiz"; readonly low: number; readonly width: number }
  | { readonly op: "floatBinary"; readonly with: FloatOp }
  | { readonly op: "floatUnary"; readonly with: FloatUnary }
  | { readonly op: "toFloat" }
  /** Truncates; saturates out of range and gives 0 for NaN. */
  | { readonly op: "toInteger" }
  /** ToInt32 of any double. */
  | { readonly op: "toInt32" }
  /** uses: base and, when `indexed`, index. */
  | { readonly op: "load"; readonly cell: MemoryCell; readonly offset: number; readonly indexed: boolean; readonly shift: number }
  /** uses: value, base and, when `indexed`, index. */
  | { readonly op: "store"; readonly cell: MemoryCell; readonly offset: number; readonly indexed: boolean; readonly shift: number }
  | { readonly op: "loadModule"; readonly module: ModuleVariable }
  | { readonly op: "storeModule"; readonly module: ModuleVariable }
  /** `checked`: it may be an address that no number holds, which ends the program with the message of the general version. */
  | { readonly op: "unbox"; readonly checked: boolean }
  | { readonly op: "box" }
  /** Throws, as the general version does, when uses[0] is not a string. */
  | { readonly op: "checkText"; readonly of: "length" | "byte" }
  | { readonly op: "label"; readonly name: string }
  | { readonly op: "jump"; readonly to: string }
  | { readonly op: "branch"; readonly test: Test; readonly condition: Condition; readonly to: string }
  | { readonly op: "set"; readonly test: Test; readonly condition: Condition }
  /** The last two uses are the value when the condition holds and when it does not. */
  | { readonly op: "select"; readonly test: Test; readonly condition: Condition }
  /** The static object of a text. */
  | { readonly op: "text"; readonly value: string }
  /**
   * Integer arguments go in registers from `first` on. With `outside`, argument i is a Value and goes where the general
   * convention puts it, or it is one of these and goes in a floating-point register. `host`: a function of the C library.
   */
  | { readonly op: "call"; readonly callee: string; readonly first: number; readonly outside?: readonly number[]; readonly host?: boolean }
  | { readonly op: "return" }
);
export type InstructionOf<K extends Instruction["op"]> = Extract<Instruction, { op: K }>;

export interface Code {
  readonly name: string;
  readonly list: readonly Instruction[];
  /** Loop nesting of each instruction. */
  readonly depths: readonly number[];
  readonly floats: readonly boolean[];
  /** Registers whose value can be produced again instead of kept: constants, texts and constant module variables. */
  readonly again: ReadonlyMap<Reg, Instruction>;
}

export const TEXT_BYTES = 24, ARRAY_COUNT = 24, DATA = 40;
const WHOLE: MemoryCell = { bytes: 8, signed: true, float: false }, BYTE: MemoryCell = { bytes: 1, signed: false, float: false };
export const TAG_SHIFT = 3;

export function isIntegerVariable(v: Variable): boolean {
  return v.type !== "number" || (v.range !== null && isExactInteger(v.range, v.signedZero));
}
export function returnsInteger(fn: NumericFunction): boolean {
  return fn.result !== "number" || (fn.resultRange !== null && isExactInteger(fn.resultRange, fn.resultSignedZero));
}

export const INVERSE: Readonly<Record<Condition, Condition>> = { eq: "ne", ne: "eq", lt: "ge", ge: "lt", gt: "le", le: "gt", mi: "pl", pl: "mi", ls: "hi", hi: "ls", lo: "hs", hs: "lo" };
const INTEGER_CONDITION: Readonly<Record<CompareOp, Condition>> = { lt: "lt", le: "le", gt: "gt", ge: "ge", eq: "eq", ne: "ne" };
/** False for a NaN, except `ne`. */
const FLOAT_CONDITION: Readonly<Record<CompareOp, Condition>> = { lt: "mi", le: "ls", gt: "gt", ge: "ge", eq: "eq", ne: "ne" };
const MIRROR: Readonly<Record<CompareOp, CompareOp>> = { lt: "gt", le: "ge", gt: "lt", ge: "le", eq: "eq", ne: "ne" };

/** 0..4095, or that shifted by 12, of either sign: what add, sub and cmp take. */
export function isAddImmediate(value: number): boolean {
  const size = Math.abs(value);
  return Number.isInteger(value) && (size < 4096 || (size < 2 ** 24 && size % 4096 === 0));
}
/** A run of ones, possibly rotated, repeated: what and/orr/eor/tst take. */
export function isLogicImmediate(value: number): boolean {
  let bits = BigInt.asUintN(64, BigInt(value));
  if (bits === 0n || bits === 2n ** 64n - 1n) return false;
  let size = 64n;
  while (size > 2n) {
    const half = size / 2n, mask = (1n << half) - 1n;
    if ((bits & mask) !== ((bits >> half) & mask)) break;
    bits &= mask;
    size = half;
  }
  const full = (1n << size) - 1n;
  for (let i = 0n; i < size; i++) {
    const turned = ((bits >> i) | (bits << (size - i))) & full;
    if ((turned & (turned + 1n)) === 0n) return true;
  }
  return false;
}
/** fmov takes ±(16..31)/16 * 2^(-3..4). */
export function isFloatImmediate(value: number): boolean {
  const size = Math.abs(value);
  if (!(size >= 0.125 && size <= 31)) return false;
  const scale = 2 ** Math.floor(Math.log2(size));
  return Number.isInteger((size / scale) * 16);
}
export function fitsAccess(offset: number, bytes: number): boolean {
  return Number.isInteger(offset) && ((offset >= 0 && offset % bytes === 0 && offset / bytes < 4096) || (offset >= -256 && offset <= 255));
}
export function log2(value: number): number { const k = Math.log2(value); return Number.isInteger(k) && 2 ** k === value ? k : -1; }

interface Operand { readonly test: Test; readonly uses: readonly Reg[]; readonly condition: Condition }

class Lowering {
  private readonly entry: Instruction[] = [];
  private readonly list: Instruction[] = [];
  private readonly depths: number[] = [];
  private readonly floats: boolean[] = [];
  private readonly again = new Map<Reg, Instruction>();
  private readonly variables = new Map<Variable, Reg>();
  private readonly labels = new Map<Target, string>();
  private readonly modules = new Map<ModuleVariable, Reg>();
  private readonly reals = new Map<number, Reg>();
  private readonly data = new Map<Variable, Reg>();
  private readonly hoisted = new Set<ModuleVariable>();
  private depth = 0;
  private label = 0;

  constructor(private readonly fn: NumericFunction, private readonly functions: ReadonlyMap<string, NumericFunction>, private readonly prefix: string) {}

  run(): Code {
    this.findHoisted();
    const params: Instruction[] = [];
    let integers = 0, reals = 0;
    for (const p of this.fn.params) {
      const reg = this.variable(p), index = isIntegerVariable(p) ? integers++ : reals++;
      params.push({ op: "param", def: reg, uses: [], index });
    }
    for (const p of this.fn.params) if (p.type === "string" && this.verifiedAtEntry.has(p)) this.readData(p);
    this.statements(this.fn.body);
    const last = this.list[this.list.length - 1];
    if (last?.op !== "return") this.emit({ op: "return", def: null, uses: [] });
    const list = [...params, ...this.entry, ...this.list];
    return { name: this.fn.name, list, depths: [...new Array<number>(params.length + this.entry.length).fill(0), ...this.depths], floats: this.floats, again: this.again };
  }

  /** Module values read in a loop or more than once are read once, at the entry. */
  private findHoisted(): void {
    const seen = new Set<ModuleVariable>(), needsCheck = new Set<Variable>();
    let depth = 0;
    const expression = (e: Expression): void => visitExpression(e, {
      expression: (x) => {
        if (x.kind === "module" && x.module.constant) { if (depth > 0 || seen.has(x.module)) this.hoisted.add(x.module); seen.add(x.module); }
        if (x.kind === "textByte" && x.text.kind === "variable" && x.text.variable.writes === 1) this.bytesOf.add(x.text.variable);
        if ((x.kind === "textByte" || x.kind === "textLength") && !x.verified && x.text.kind === "variable") needsCheck.add(x.text.variable);
      },
      statement: (s) => { if (s.kind === "loop") depth += 1; },
    });
    const statements = (list: readonly Statement[]): void => {
      for (const s of list) {
        if (s.kind === "loop") {
          depth += 1;
          if (s.before) expression(s.before);
          statements(s.body); statements(s.update);
          if (s.after) expression(s.after);
          depth -= 1;
        } else if (s.kind === "if") { expression(s.condition); statements(s.then); statements(s.otherwise); }
        else if (s.kind === "block") statements(s.body);
        else visitStatements([s], { expression: (e) => { if (e.kind === "module" || e.kind === "textByte" || e.kind === "textLength") expression(e); } });
      }
    };
    statements(this.fn.body);
    for (const p of this.fn.params) if (this.bytesOf.has(p) && !needsCheck.has(p)) this.verifiedAtEntry.add(p);
  }
  /** Texts whose bytes are read: the address of the bytes is loaded once, where the text is first known to be one. */
  private readonly bytesOf = new Set<Variable>();
  private readonly verifiedAtEntry = new Set<Variable>();

  private reg(float: boolean): Reg { this.floats.push(float); return this.floats.length - 1; }
  private emit(i: Instruction): void { this.list.push(i); this.depths.push(this.depth); }
  private define(float: boolean, make: (def: Reg) => Instruction): Reg { const def = this.reg(float); this.emit(make(def)); return def; }
  private variable(v: Variable): Reg {
    let reg = this.variables.get(v);
    if (reg === undefined) { reg = this.reg(!isIntegerVariable(v)); this.variables.set(v, reg); }
    return reg;
  }
  private fresh(): string { this.label += 1; return `.L_num_${this.prefix}_${this.label}`; }
  private labelOf(target: Target): string {
    let name = this.labels.get(target);
    if (name === undefined) { name = this.fresh(); this.labels.set(target, name); }
    return name;
  }
  private place(name: string): void { this.emit({ op: "label", def: null, uses: [], name }); }
  private jump(to: string): void { this.emit({ op: "jump", def: null, uses: [], to }); }

  private integer(value: number): Reg {
    const def = this.define(false, (reg) => ({ op: "integer", def: reg, uses: [], value: value + 0 }));
    this.again.set(def, this.list[this.list.length - 1]!);
    return def;
  }
  private real(constant: number): Reg {
    const known = this.reals.get(constant);
    if (known !== undefined && !Object.is(constant, -0)) return known;
    const def = this.reg(true), make: Instruction = { op: "real", def, uses: [], value: constant };
    this.again.set(def, make);
    if (this.depth > 0 && !isFloatImmediate(constant) && constant !== 0 && !Number.isNaN(constant)) { this.entry.push(make); this.reals.set(constant, def); }
    else this.emit(make);
    return def;
  }
  private module(module: ModuleVariable): Reg {
    const known = this.modules.get(module);
    if (known !== undefined) return known;
    const def = this.reg(false), make: Instruction = { op: "loadModule", def, uses: [], module };
    if (!this.hoisted.has(module)) { this.emit(make); return def; }
    this.entry.push(make);
    this.again.set(def, make);
    this.modules.set(module, def);
    return def;
  }
  private binary(op: IntegerOp, a: Reg, b: Reg): Reg { return this.define(false, (def) => ({ op: "binary", def, uses: [a, b], with: op })); }
  private unary(op: IntegerUnary, a: Reg): Reg { return this.define(false, (def) => ({ op: "unary", def, uses: [a], with: op })); }
  private addImmediate(a: Reg, constant: number): Reg {
    if (constant === 0) return a;
    return isAddImmediate(constant) ? this.define(false, (def) => ({ op: "addImmediate", def, uses: [a], value: constant })) : this.binary("add", a, this.integer(constant));
  }
  private shift(op: "lsl" | "asr", a: Reg, by: number): Reg { return by === 0 ? a : this.define(false, (def) => ({ op: "shift", def, uses: [a], with: op, by })); }
  private toFloat(a: Reg): Reg { return this.define(true, (def) => ({ op: "toFloat", def, uses: [a] })); }
  private toInteger(a: Reg): Reg { return this.define(false, (def) => ({ op: "toInteger", def, uses: [a] })); }

  /** The register of an operand that must keep its value while `later` is evaluated. */
  private held(reg: Reg, later: readonly Expression[]): Reg {
    let written = false;
    for (const x of later) visitExpression(x, { statement: (s) => { if (s.kind === "set" && this.variables.get(s.variable) === reg) written = true; } });
    return written ? this.define(this.floats[reg]!, (def) => ({ op: "copy", def, uses: [reg] })) : reg;
  }

  private exact(e: Expression, seen: boolean): boolean { return e.range !== null && isExactInteger(e.range, seen); }
  /** Whether its value comes out in a floating-point register. */
  private isFloat(e: Expression, seen: boolean): boolean {
    switch (e.kind) {
      case "number": return !this.exact(e, seen);
      case "variable": return !isIntegerVariable(e.variable);
      case "module": return e.type === "number" && e.module.mode === "value";
      case "arithmetic": return !this.wholeOperands(e, seen);
      case "negate": case "math": return !this.exact(e, seen) || children(e).some((x) => this.isFloat(x, false));
      case "choose": return e.type === "number" && (!this.exact(e, seen) || this.isFloat(e.then, seen) || this.isFloat(e.otherwise, seen));
      case "load": return e.cell.float;
      case "textByte": return !e.inside;
      case "outside": return e.type === "number";
      case "call": return !returnsInteger(this.functions.get(e.callee)!);
      case "block": return this.isFloat(e.value, seen);
      default: return false;
    }
  }
  /** The operation gives the same result on 64-bit integers, and its operands are already there. */
  private wholeOperands(e: ExpressionOf<"arithmetic">, seen: boolean): boolean {
    if (e.op === "div" || !this.integersGive(e, seen)) return false;
    const [left, right] = operandZeros(e, seen);
    return !this.isFloat(e.left, left) && !this.isFloat(e.right, right);
  }
  private integersGive(e: ExpressionOf<"arithmetic">, seen: boolean): boolean {
    const [left, right] = operandZeros(e, seen);
    return e.op !== "div" && this.exact(e, seen) && this.exact(e.left, left) && this.exact(e.right, right);
  }

  /** Its value in an integer register; only asked of exact integers, booleans, texts and arrays. */
  private whole(e: Expression): Reg {
    switch (e.kind) {
      case "number": return this.integer(Math.trunc(e.value));
      case "boolean": return this.integer(e.value ? 1 : 0);
      case "variable": { const reg = this.variable(e.variable); return isIntegerVariable(e.variable) ? reg : this.toInteger(reg); }
      case "module": {
        if (e.type === "boolean") return this.isTrue(this.module(e.module));
        if (e.type !== "number" || e.module.mode === "raw") return this.module(e.module);
        break;
      }
      case "special": return this.integer(e.value);
      case "text": return this.text(e.value);
      case "toValue": return this.valueOf(e.value);
      case "outside": if (e.type === "number") break; return e.type === "boolean" ? this.isTrue(this.outside(e)) : this.outside(e);
      case "arithmetic": if (this.integersGive(e, false)) return this.wholeArithmetic(e); break;
      case "bits": return this.bits(e);
      case "negate": if (this.exact(e.value, false)) return this.unary("neg", this.whole(e.value)); break;
      case "compare": return this.setting(e);
      case "logic": case "not": return this.truth(e);
      case "choose": return this.choose(e, false, false);
      case "load": return this.load(e);
      case "textLength": return this.length(e);
      case "textByte": return this.byte(e, false);
      case "arrayLength": return this.field(this.whole(e.array), ARRAY_COUNT);
      case "element": return this.element(e);
      case "math": if (this.exact(e, false) && e.args.every((x) => this.exact(x, false))) return this.wholeMath(e); break;
      case "call": if (returnsInteger(this.functions.get(e.callee)!)) return this.call(e.callee, e.args, false)!; break;
      case "block": this.block(e.body, e.exit); return this.whole(e.value);
    }
    return this.toInteger(this.float(e, false));
  }

  private wholeArithmetic(e: ExpressionOf<"arithmetic">): Reg {
    const { left, right } = e;
    switch (e.op) {
      case "add": {
        if (right.kind === "number") return this.addImmediate(this.whole(left), right.value);
        if (left.kind === "number") return this.addImmediate(this.whole(right), left.value);
        const scaled = this.scaled(right) ? right : this.scaled(left) ? left : null;
        if (scaled && !writesVariables(left) && !writesVariables(right)) return this.addScaled(this.whole(scaled === right ? left : right), scaled);
        const a = this.held(this.whole(left), [right]);
        return this.binary("add", a, this.whole(right));
      }
      case "sub": {
        if (right.kind === "number") return this.addImmediate(this.whole(left), -right.value);
        const a = this.held(this.whole(left), [right]);
        return this.binary("sub", a, this.whole(right));
      }
      case "mul": {
        const factor = right.kind === "number" ? right.value : left.kind === "number" ? left.value : null;
        if (factor !== null) return this.times(this.whole(right.kind === "number" ? left : right), factor);
        const a = this.held(this.whole(left), [right]);
        return this.binary("mul", a, this.whole(right));
      }
      default: {
        const a = this.held(this.whole(left), [right]), power = right.kind === "number" ? log2(right.value) : -1;
        if (power >= 0 && rangeOf(left).lo >= 0) return power === 0 ? this.integer(0) : this.define(false, (def) => ({ op: "field", def, uses: [a], with: "ubfx", low: 0, width: power }));
        const b = this.whole(right), quotient = this.binary("sdiv", a, b);
        return this.define(false, (def) => ({ op: "multiplyAdd", def, uses: [quotient, b, a], subtract: true }));
      }
    }
  }
  /** A product by a constant that one or two shifted additions can add. */
  private scaled(e: Expression): e is ExpressionOf<"arithmetic"> {
    if (e.kind !== "arithmetic" || e.op !== "mul" || !this.integersGive(e, false)) return false;
    const factor = e.right.kind === "number" ? e.right.value : e.left.kind === "number" ? e.left.value : 0;
    return factor > 0 && split(factor) !== null;
  }
  private addScaled(base: Reg, e: ExpressionOf<"arithmetic">): Reg {
    const constant = e.right.kind === "number" ? e.right : e.left, other = constant === e.right ? e.left : e.right;
    const { odd, shift } = split(constant.kind === "number" ? constant.value : 1)!, x = this.whole(other), index = odd === 1 ? x : this.timesOdd(x, odd);
    return shift === 0 ? this.binary("add", base, index) : this.define(false, (def) => ({ op: "addShifted", def, uses: [base, index], shift }));
  }
  private timesOdd(x: Reg, odd: number): Reg { return this.define(false, (def) => ({ op: "addShifted", def, uses: [x, x], shift: log2(odd - 1) })); }
  private times(x: Reg, factor: number): Reg {
    if (factor === 0) return this.integer(0);
    if (factor < 0) return factor === -1 ? this.unary("neg", x) : this.binary("mul", x, this.integer(factor));
    const parts = split(factor);
    if (!parts) return this.binary("mul", x, this.integer(factor));
    return this.shift("lsl", parts.odd === 1 ? x : this.timesOdd(x, parts.odd), parts.shift);
  }

  /** Its value in a floating-point register. `seen`: the sign of a zero in it is noticed. */
  private float(e: Expression, seen: boolean): Reg {
    switch (e.kind) {
      case "number": return this.real(e.value);
      case "variable": { const reg = this.variable(e.variable); return isIntegerVariable(e.variable) ? this.toFloat(reg) : reg; }
      case "module": {
        if (e.module.mode === "raw") break;
        return this.unboxed(this.module(e.module), e.module.guarded === true);
      }
      case "outside": { const reg = this.outside(e); return e.callee.returnsReal ? reg : this.unboxed(reg, false); }
      case "arithmetic": {
        if (this.wholeOperands(e, seen)) break;
        const [zeroLeft, zeroRight] = operandZeros(e, seen), a = this.held(this.float(e.left, zeroLeft), [e.right]), b = this.float(e.right, zeroRight);
        if (e.op === "mod") throw new Refusal("remainder of numbers that are not exact integers");
        const op = ({ add: "fadd", sub: "fsub", mul: "fmul", div: "fdiv" } as const)[e.op];
        return this.define(true, (def) => ({ op: "floatBinary", def, uses: [a, b], with: op }));
      }
      case "negate": {
        if (!this.isFloat(e, seen)) break;
        const a = this.float(e.value, seen);
        return this.define(true, (def) => ({ op: "floatUnary", def, uses: [a], with: "fneg" }));
      }
      case "math": if (this.isFloat(e, seen)) return this.floatMath(e, seen); break;
      case "choose": if (this.isFloat(e, seen)) return this.choose(e, true, seen); break;
      case "load": if (e.cell.float) return this.load(e); break;
      case "textByte": if (!e.inside) return this.byte(e, true); break;
      case "call": if (!returnsInteger(this.functions.get(e.callee)!)) return this.call(e.callee, e.args, true)!; break;
      case "block": this.block(e.body, e.exit); return this.float(e.value, seen);
      default: break;
    }
    return this.toFloat(this.whole(e));
  }

  /** ToInt32 of its value: `clean` when all 64 bits are right, otherwise only the low 32. */
  private word(e: Expression): { readonly reg: Reg; readonly clean: boolean } {
    if (e.kind === "number") return { reg: this.integer(e.value | 0), clean: true };
    if (e.kind === "bits") return { reg: this.bits(e), clean: isInt32(rangeOf(e)) };
    if (e.kind === "textByte") return { reg: this.byte(e, false), clean: true };
    if (this.exact(e, false)) return { reg: this.whole(e), clean: isInt32(rangeOf(e)) };
    if (isWholeDivision(e) && this.exact(e.left, false) && this.exact(e.right, false) && !this.isFloat(e.left, false) && !this.isFloat(e.right, false)) {
      const size = rangeOf(e.left);
      return { reg: this.quotient(e), clean: size.lo > -(2 ** 31) && size.hi < 2 ** 31 };
    }
    const value = this.float(e, false), range = rangeOf(e);
    if (range.lo > -(2 ** 63) && range.hi < 2 ** 63) return { reg: this.toInteger(value), clean: range.lo > -(2 ** 31) - 1 && range.hi < 2 ** 31 };
    return { reg: this.define(false, (def) => ({ op: "toInt32", def, uses: [value] })), clean: true };
  }
  /** Truncated quotient; a division by zero gives 0, as ToInt32 of an infinity or a NaN does. */
  private quotient(e: ExpressionOf<"arithmetic">): Reg {
    const a = this.held(this.whole(e.left), [e.right]), power = e.right.kind === "number" ? log2(e.right.value) : -1;
    return power >= 0 && rangeOf(e.left).lo >= 0 ? this.shift("asr", a, power) : this.binary("sdiv", a, this.whole(e.right));
  }
  private clean(e: Expression): Reg { const { reg, clean } = this.word(e); return clean ? reg : this.unary("sxtw", reg); }

  private bits(e: ExpressionOf<"bits">): Reg {
    const { op, left, right } = e;
    if (right.kind === "number") {
      const constant = right.value | 0, by = constant & 31;
      switch (op) {
        case "and": case "or": case "xor": {
          if (op === "and" ? constant === -1 : constant === 0) return this.clean(left);
          // A mask without the sign bit clears everything above it, so the upper half does not matter.
          const a = op === "and" && constant >= 0 ? this.word(left).reg : this.clean(left);
          if (op === "xor" && constant === -1) return this.unary("mvn", a);
          const instruction = op === "and" ? "and" as const : op === "or" ? "orr" as const : "eor" as const;
          return isLogicImmediate(constant) ? this.define(false, (def) => ({ op: "logicImmediate", def, uses: [a], with: instruction, value: constant })) : this.binary(instruction, a, this.integer(constant));
        }
        case "shl": case "shr": {
          if (by === 0) return this.clean(left);
          const { reg, clean } = this.word(left);
          if (op === "shr" && clean) return this.shift("asr", reg, by);
          return this.define(false, (def) => ({ op: "field", def, uses: [reg], with: op === "shl" ? "sbfiz" : "sbfx", low: by, width: 32 - by }));
        }
        case "ushr": { const { reg } = this.word(left); return this.define(false, (def) => ({ op: "field", def, uses: [reg], with: "ubfx", low: by, width: 32 - by })); }
      }
    }
    const logical = op === "and" || op === "or" || op === "xor";
    const a = this.held(logical ? this.clean(left) : this.word(left).reg, [right]), b = logical ? this.clean(right) : this.word(right).reg;
    return this.binary(({ and: "and", or: "orr", xor: "eor", shl: "shlWord", shr: "shrWord", ushr: "ushrWord" } as const)[op], a, b);
  }

  private wholeMath(e: ExpressionOf<"math">): Reg {
    const first = e.args[0]!, second = e.args[1];
    if (e.op === "min" || e.op === "max") {
      const a = this.held(this.whole(first), [second!]), b = this.whole(second!);
      return this.define(false, (def) => ({ op: "select", def, uses: [a, b, a, b], test: { kind: "integer" }, condition: e.op === "min" ? "lt" : "gt" }));
    }
    const a = this.whole(first);
    if (e.op !== "abs") return a;
    const opposite = this.unary("neg", a);
    return this.define(false, (def) => ({ op: "select", def, uses: [a, opposite, a], test: { kind: "immediate", value: 0 }, condition: "lt" }));
  }
  private floatMath(e: ExpressionOf<"math">, seen: boolean): Reg {
    const unary: Partial<Record<MathOp, FloatUnary>> = { floor: "frintm", ceil: "frintp", trunc: "frintz", abs: "fabs", sqrt: "fsqrt" };
    const first = e.args[0]!, second = e.args[1], a = this.float(first, seen), op = unary[e.op];
    if (op) return this.define(true, (def) => ({ op: "floatUnary", def, uses: [a], with: op }));
    const held = this.held(a, [second!]), b = this.float(second!, seen);
    return this.define(true, (def) => ({ op: "floatBinary", def, uses: [held, b], with: e.op === "min" ? "fmin" : "fmax" }));
  }

  private field(owner: Reg, offset: number): Reg { return this.define(false, (def) => ({ op: "load", def, uses: [owner], cell: WHOLE, offset, indexed: false, shift: 0 })); }
  private address(base: Expression, offset: Expression, bytes: number): { readonly uses: readonly Reg[]; readonly offset: number; readonly indexed: boolean; readonly shift: number } {
    if (offset.kind === "number") {
      const reg = this.whole(base);
      return fitsAccess(offset.value, bytes) ? { uses: [reg], offset: offset.value, indexed: false, shift: 0 } : { uses: [this.addImmediate(reg, Math.trunc(offset.value))], offset: 0, indexed: false, shift: 0 };
    }
    const reg = this.held(this.whole(base), [offset]);
    // base + (x * k + constant): the constant goes in the access.
    const constant = offset.kind === "arithmetic" && offset.op === "add" && offset.right.kind === "number" && fitsAccess(offset.right.value, bytes) && this.integersGive(offset, false) ? offset.right.value : null;
    const moving = constant !== null && offset.kind === "arithmetic" ? offset.left : offset;
    if (this.scaled(moving)) {
      const factor = moving.right.kind === "number" ? moving.right.value : moving.left.kind === "number" ? moving.left.value : 1;
      if (constant === null && factor === bytes) return { uses: [reg, this.whole(moving.right.kind === "number" ? moving.left : moving.right)], offset: 0, indexed: true, shift: log2(bytes) };
      return { uses: [this.addScaled(reg, moving)], offset: constant ?? 0, indexed: false, shift: 0 };
    }
    const index = this.whole(moving);
    return constant === null ? { uses: [reg, index], offset: 0, indexed: true, shift: 0 } : { uses: [this.binary("add", reg, index)], offset: constant, indexed: false, shift: 0 };
  }
  private load(e: ExpressionOf<"load">): Reg {
    const { uses, ...place } = this.address(e.base, e.offset, e.cell.bytes);
    if (e.cell.float || e.cell.bytes < 8) return this.define(e.cell.float, (def) => ({ op: "load", def, uses, cell: e.cell, ...place }));
    // A Value holds 61 bits of a word: the general version reads the same number.
    const word = this.define(false, (def) => ({ op: "load", def, uses, cell: e.cell, ...place }));
    return this.define(false, (def) => ({ op: "field", def, uses: [word], with: "sbfx", low: 0, width: 61 }));
  }

  /** Loads the address of the bytes of a text that is known to be one. */
  private readData(text: Variable): void {
    if (!this.bytesOf.has(text)) return;
    let reg = this.data.get(text);
    if (reg === undefined) { reg = this.reg(false); this.data.set(text, reg); }
    this.emit({ op: "load", def: reg, uses: [this.variable(text)], cell: WHOLE, offset: DATA, indexed: false, shift: 0 });
  }
  private textOf(e: ExpressionOf<"textLength" | "textByte">): Reg {
    const text = this.whole(e.text);
    if (!e.verified) {
      this.emit({ op: "checkText", def: null, uses: [text], of: e.kind === "textLength" ? "length" : "byte" });
      if (e.text.kind === "variable") this.readData(e.text.variable);
    }
    return text;
  }
  private length(e: ExpressionOf<"textLength">): Reg { return this.field(this.textOf(e), TEXT_BYTES); }
  /** A byte of a text; past the end it is NaN, or 0 when an integer is asked. */
  private byte(e: ExpressionOf<"textByte">, float: boolean): Reg {
    const held = this.held(this.textOf(e), [e.index]), index = this.whole(e.index);
    const data = (e.text.kind === "variable" ? this.data.get(e.text.variable) : undefined) ?? this.field(held, DATA);
    const read = (def: Reg): Instruction => ({ op: "load", def, uses: [data, index], keeps: [held], cell: BYTE, offset: 0, indexed: true, shift: 0 });
    if (e.inside) { const reg = this.define(false, read); return float ? this.toFloat(reg) : reg; }
    const size = this.field(held, TEXT_BYTES), out = this.reg(float), done = this.fresh();
    this.emit(float ? { op: "real", def: out, uses: [], value: NaN } : { op: "integer", def: out, uses: [], value: 0 });
    this.emit({ op: "branch", def: null, uses: [index, size], test: { kind: "integer" }, condition: "hs", to: done });
    if (float) { const value = this.define(false, read); this.emit({ op: "toFloat", def: out, uses: [value] }); }
    else this.emit(read(out));
    this.place(done);
    return out;
  }
  /** An element of an array; `undefined` past the end. */
  private element(e: ExpressionOf<"element">): Reg {
    const array = this.held(this.whole(e.array), [e.index]), index = this.whole(e.index), count = this.field(array, ARRAY_COUNT);
    const out = this.reg(false), done = this.fresh();
    this.emit({ op: "integer", def: out, uses: [], value: UNDEFINED });
    this.emit({ op: "branch", def: null, uses: [index, count], test: { kind: "integer" }, condition: "hs", to: done });
    const data = this.field(array, DATA);
    this.emit({ op: "load", def: out, uses: [data, index], keeps: [array], cell: WHOLE, offset: 0, indexed: true, shift: 3 });
    this.place(done);
    return out;
  }

  private call(callee: string, args: readonly Expression[], float: boolean | null): Reg | null {
    const { params } = this.functions.get(callee)!;
    const uses = args.map((arg, i) => {
      const p = params[i]!, reg = isIntegerVariable(p) ? this.whole(arg) : this.float(arg, p.signedZero);
      return this.held(reg, args.slice(i + 1));
    });
    const def = float === null ? null : this.reg(float);
    this.emit({ op: "call", def, uses, callee, first: 0 });
    return def;
  }

  /** The result as the general version leaves it: a Value, or a double when the function returns one in a register. */
  private outside(e: ExpressionOf<"outside">): Reg {
    const { name, params, reals, returnsReal } = e.callee;
    const uses = e.args.map((arg, i) => this.held(reals.includes(i) ? this.float(arg, true) : this.valueOf(arg), e.args.slice(i + 1)));
    while (uses.length < params) uses.push(this.integer(UNDEFINED));
    return this.define(returnsReal, (def) => ({ op: "call", def, uses, callee: name, first: 1, outside: reals }));
  }
  private isTrue(value: Reg): Reg { return this.define(false, (def) => ({ op: "set", def, uses: [value], test: { kind: "immediate", value: TRUE }, condition: "eq" })); }
  private unboxed(value: Reg, checked: boolean): Reg { return this.define(true, (def) => ({ op: "unbox", def, uses: [value], checked })); }
  private text(value: string): Reg {
    const def = this.define(false, (reg) => ({ op: "text", def: reg, uses: [], value }));
    this.again.set(def, this.list[this.list.length - 1]!);
    return def;
  }
  /** Its Value, in an integer register. */
  private valueOf(e: Expression): Reg {
    if (e.kind === "boolean") return this.integer(e.value ? TRUE : FALSE);
    if (e.type === "boolean") return this.addImmediate(this.shift("lsl", this.whole(e), TAG_SHIFT), FALSE);
    if (e.type !== "number") return this.whole(e);
    if (e.kind === "number" && Number.isSafeInteger(e.value) && !Object.is(e.value, -0)) {
      const word = e.value * 2 ** TAG_SHIFT + 1;
      // A double, which this compiler counts with, does not hold the word of a number above 2^50.
      return Number.isSafeInteger(word) ? this.integer(word) : this.addImmediate(this.shift("lsl", this.integer(e.value), TAG_SHIFT), 1);
    }
    if (this.exact(e, true) && !this.isFloat(e, true)) return this.addImmediate(this.shift("lsl", this.whole(e), TAG_SHIFT), 1);
    const value = this.float(e, true);
    return this.define(false, (def) => ({ op: "box", def, uses: [value] }));
  }

  private operands(e: ExpressionOf<"compare">): Operand {
    const { left, right } = e;
    if (left.kind === "number" && right.kind !== "number") return this.operands({ ...e, op: MIRROR[e.op], left: right, right: left });
    if (left.type !== "number" || (this.exact(left, false) && this.exact(right, false) && !this.isFloat(left, false) && !this.isFloat(right, false))) {
      const condition = INTEGER_CONDITION[e.op];
      if (right.kind === "number") {
        if (right.value === 0 && left.kind === "bits" && left.op === "and" && left.right.kind === "number" && (e.op === "eq" || e.op === "ne")) {
          const mask = left.right.value | 0;
          if (mask > 0 && isLogicImmediate(mask)) return { test: { kind: "mask", value: mask }, uses: [this.word(left.left).reg], condition };
        }
        if (isAddImmediate(right.value)) return { test: { kind: "immediate", value: right.value }, uses: [this.whole(left)], condition };
      }
      if (right.kind === "special") return { test: { kind: "immediate", value: right.value }, uses: [this.whole(left)], condition };
      const a = this.held(this.whole(left), [right]);
      return { test: { kind: "integer" }, uses: [a, this.whole(right)], condition };
    }
    const condition = FLOAT_CONDITION[e.op], a = this.held(this.float(left, false), [right]);
    if (right.kind === "number" && right.value === 0) return { test: { kind: "floatZero" }, uses: [a], condition };
    return { test: { kind: "float" }, uses: [a, this.float(right, false)], condition };
  }
  private setting(e: ExpressionOf<"compare">): Reg {
    const { test, uses, condition } = this.operands(e);
    return this.define(false, (def) => ({ op: "set", def, uses, test, condition }));
  }
  private truth(e: Expression): Reg {
    const out = this.reg(false), done = this.fresh();
    this.emit({ op: "integer", def: out, uses: [], value: 0 });
    this.branch(e, done, false);
    this.emit({ op: "integer", def: out, uses: [], value: 1 });
    this.place(done);
    return out;
  }
  /** Whether the analysis settled a condition that has no effects. */
  private settled(e: Expression): boolean | null {
    if (e.range === null || e.range.lo !== e.range.hi) return null;
    let pure = true;
    visitExpression(e, { expression: (x) => { if (x.kind === "block" || x.kind === "call" || x.kind === "outside" || x.kind === "textLength" || x.kind === "textByte") pure = false; } });
    return pure ? e.range.lo === 1 : null;
  }
  /** Goes to `to` when the condition is `sense`, otherwise continues. */
  private branch(e: Expression, to: string, sense: boolean): void {
    const settled = this.settled(e);
    if (settled !== null) { if (settled === sense) this.jump(to); return; }
    switch (e.kind) {
      case "not": this.branch(e.value, to, !sense); return;
      case "logic": {
        // `and` jumps on false as soon as one side is false; `or` jumps on true as soon as one side is true.
        if ((e.op === "and") === !sense) { this.branch(e.left, to, sense); this.branch(e.right, to, sense); return; }
        const skip = this.fresh();
        this.branch(e.left, skip, !sense);
        this.branch(e.right, to, sense);
        this.place(skip);
        return;
      }
      case "compare": {
        const { test, uses, condition } = this.operands(e);
        this.emit({ op: "branch", def: null, uses, test, condition: sense ? condition : INVERSE[condition], to });
        return;
      }
      default: this.emit({ op: "branch", def: null, uses: [this.whole(e)], test: { kind: "immediate", value: 0 }, condition: sense ? "ne" : "eq", to });
    }
  }

  /** Worth evaluating even when it is not chosen: no memory, no calls, no division. */
  private light(e: Expression): boolean {
    let cost = 0;
    visitExpression(e, {
      expression: (x) => {
        if (x.kind === "number" || x.kind === "boolean" || x.kind === "variable") return;
        cost += x.kind === "bits" || (x.kind === "arithmetic" && x.op !== "div" && x.op !== "mod") ? 1 : 100;
      },
    });
    return cost <= 2;
  }
  private choose(e: ExpressionOf<"choose">, float: boolean, seen: boolean): Reg {
    const { condition, then, otherwise } = e, take = (x: Expression): Reg => (float ? this.float(x, seen) : this.whole(x)), settled = this.settled(condition);
    if (settled !== null) return take(settled ? then : otherwise);
    if (condition.kind === "compare" && this.light(then) && this.light(otherwise) && !writesVariables(condition)) {
      const a = take(then), b = take(otherwise), { test, uses, condition: when } = this.operands(condition);
      return this.define(float, (def) => ({ op: "select", def, uses: [...uses, a, b], test, condition: when }));
    }
    const out = this.reg(float), other = this.fresh(), done = this.fresh();
    this.branch(condition, other, false);
    this.move(out, take(then));
    this.jump(done);
    this.place(other);
    this.move(out, take(otherwise));
    this.place(done);
    return out;
  }
  private move(def: Reg, from: Reg): void { this.emit({ op: "copy", def, uses: [from] }); }

  private block(body: readonly Statement[], exit: Target | null): void {
    this.statements(body);
    if (exit) this.place(this.labelOf(exit));
  }
  private statements(list: readonly Statement[]): void { for (const s of list) this.statement(s); }
  private statement(s: Statement): void {
    switch (s.kind) {
      case "set": {
        const value = isIntegerVariable(s.variable) ? this.whole(s.value) : this.float(s.value, s.variable.signedZero);
        this.move(this.variable(s.variable), value);
        return;
      }
      case "setModule": {
        this.emit({ op: "storeModule", def: null, uses: [this.valueOf(s.value)], module: s.module });
        return;
      }
      case "store": this.store(s); return;
      case "evaluate": if (s.value.type === "number" && this.isFloat(s.value, false)) this.float(s.value, false); else this.whole(s.value); return;
      case "range": {
        const uses = s.args.map((arg, i) => this.held(this.whole(arg), s.args.slice(i + 1)));
        this.emit({ op: "call", def: null, uses, callee: s.callee, first: 0, host: true });
        return;
      }
      case "run": this.call(s.callee, s.args, null); return;
      case "if": {
        const settled = this.settled(s.condition);
        if (settled !== null) { this.statements(settled ? s.then : s.otherwise); return; }
        const other = this.fresh();
        this.branch(s.condition, other, false);
        this.statements(s.then);
        if (s.otherwise.length > 0) {
          const done = this.fresh();
          this.jump(done);
          this.place(other);
          this.statements(s.otherwise);
          this.place(done);
        } else this.place(other);
        return;
      }
      case "loop": {
        const top = this.fresh(), check = this.fresh();
        if (s.before) this.jump(check);
        this.depth += 1;
        this.place(top);
        this.statements(s.body);
        this.place(this.labelOf(s.next));
        this.statements(s.update);
        if (s.before) { this.place(check); this.branch(s.before, top, true); }
        else if (s.after) this.branch(s.after, top, true);
        else this.jump(top);
        this.depth -= 1;
        this.place(this.labelOf(s.exit));
        return;
      }
      case "jump": this.jump(this.labelOf(s.target)); return;
      case "return": {
        const uses = s.value ? [returnsInteger(this.fn) ? this.whole(s.value) : this.float(s.value, this.fn.resultSignedZero)] : [];
        this.emit({ op: "return", def: null, uses });
        return;
      }
      case "block": this.block(s.body, s.exit); return;
    }
  }
  private store(s: StatementOf<"store">): void {
    const { cell } = s, { uses, ...place } = this.address(s.base, s.offset, cell.bytes);
    const from = uses.map((reg) => this.held(reg, [s.value]));
    const value = cell.float ? this.float(s.value, true) : cell.bytes === 8 || this.exact(s.value, false) ? this.whole(s.value) : this.stored(s.value);
    this.emit({ op: "store", def: null, uses: [value, ...from], cell, ...place });
  }
  private stored(e: Expression): Reg {
    if (e.kind === "textByte" || e.kind === "bits" || isWholeDivision(e)) return this.word(e).reg;
    return this.toInteger(this.float(e, false));
  }
}

/** factor = odd * 2^shift with an odd part that one shifted addition makes. */
function split(factor: number): { readonly odd: number; readonly shift: number } | null {
  if (!Number.isInteger(factor) || factor <= 0 || factor >= 2 ** 31) return null;
  let odd = factor, shift = 0;
  while (odd % 2 === 0) { odd /= 2; shift += 1; }
  return odd === 1 || log2(odd - 1) >= 0 ? { odd, shift } : null;
}

const { undefined: UNDEFINED, true: TRUE, false: FALSE } = VALUE;

export function lower(fn: NumericFunction, functions: ReadonlyMap<string, NumericFunction>, prefix: string): Code { return new Lowering(fn, functions, prefix).run(); }
