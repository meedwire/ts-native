/**
 * Functions of `"use raw"` modules, where every number is a machine word, lowered straight to the code of the lane.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Same operations and calling convention as the stack-based emission in `../expr.ts`: words of 64 bits, unsigned order
 * unless the IR proves a signed one, arguments from x1, result in x0. What is not listed is refused, never guessed.
 */
import type { IRBinary, IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS } from "../../../features/ts/catalog.ts";
import type { Machine, Symbols } from "./machine.ts";
import { READS, Refusal, WRITES } from "./build.ts";
import {
  fitsAccess, INVERSE, isAddImmediate, isLogicImmediate, log2,
  type Code, type Condition, type Instruction, type IntegerOp, type Reg, type Test,
} from "./code.ts";
import { allocate } from "./registers.ts";

/** What a name of the module, outside the function, means. */
export type WordName = { readonly kind: "constant"; readonly value: number } | { readonly kind: "variable"; readonly label: string };

export interface WordContext {
  readonly name: (name: string) => WordName | null;
  readonly function: (name: string) => IRFunctionDeclaration | undefined;
  /** Finished symbol of a function of the program, and of one of the C library. */
  readonly symbol: (name: string) => string;
  readonly external: (name: string) => string;
  readonly host: Symbols["host"];
}

/** Between functions of the program x0 is the environment, which these do not have; an entry of its own starts at x0. */
const FIRST_ARGUMENT = 1, INLINE_NODES = 90, INLINE_DEPTH = 4, INLINE_ROOM = 1500;
/** What the general emission leaves in x0 for a function that returns nothing. */
const UNDEFINED = 2, NULL = 10, NOTHING: IRNode = { kind: "UndefinedLiteral" };
const REGISTER_OPS: ReadonlyMap<string, IntegerOp> = new Map<string, IntegerOp>([
  ["add", "add"], ["sub", "sub"], ["mul", "mul"], ["div", "sdiv"], ["band", "and"], ["bor", "orr"], ["bxor", "eor"], ["shl", "lsl"], ["shr", "asr"], ["ushr", "lsr"],
]);
const CONDITIONS: ReadonlyMap<string, { readonly signed: Condition; readonly unsigned: Condition; readonly mirror: string }> = new Map([
  ["lt", { signed: "lt", unsigned: "lo", mirror: "gt" }], ["le", { signed: "le", unsigned: "ls", mirror: "ge" }],
  ["gt", { signed: "gt", unsigned: "hi", mirror: "lt" }], ["ge", { signed: "ge", unsigned: "hs", mirror: "le" }],
  ["eq", { signed: "eq", unsigned: "eq", mirror: "eq" }], ["strictEq", { signed: "eq", unsigned: "eq", mirror: "strictEq" }],
  ["ne", { signed: "ne", unsigned: "ne", mirror: "ne" }], ["strictNe", { signed: "ne", unsigned: "ne", mirror: "strictNe" }],
]);

type Binding = { readonly reg: Reg } | { readonly constant: number };
interface Jump { readonly label: string | undefined; readonly exit: string; readonly next: string }
interface Frame { readonly name: string; readonly out: Reg | null; readonly done: string }
interface Comparison { readonly test: Test; readonly uses: readonly Reg[]; readonly condition: Condition }

function refuse(reason: string): never { throw new Refusal(reason); }

/** Size of a body, and the names it writes to. */
function survey(fn: IRFunctionDeclaration): { readonly nodes: number; readonly written: ReadonlySet<string> } {
  const written = new Set<string>();
  let nodes = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { for (const item of value) visit(item); return; }
    if (value === null || typeof value !== "object") return;
    if ("kind" in value) nodes += 1;
    if ("target" in value) { const { target } = value; if (target !== null && typeof target === "object" && "name" in target && typeof target.name === "string") written.add(target.name); }
    for (const [key, inner] of Object.entries(value)) if (key !== "loc") visit(inner);
  };
  visit(fn.body);
  return { nodes, written };
}

class Words {
  private readonly entry: Instruction[] = [];
  private readonly list: Instruction[] = [];
  private readonly depths: number[] = [];
  private readonly again = new Map<Reg, Instruction>();
  /** Constants a loop uses, made once at the entry. */
  private readonly steady = new Map<number, Reg>();
  private readonly jumps: Jump[] = [];
  private readonly frames: Frame[] = [];
  private scopes: Map<string, Binding>[] = [];
  private registers = 0;
  private depth = 0;
  private label = 0;

  constructor(private readonly context: WordContext, private readonly prefix: string, private readonly machine: Machine) {}

  function(fn: IRFunctionDeclaration, firstArgument: number): Code {
    if (fn.params.length > this.machine.registers.generalArguments) refuse("too many parameters");
    const scope = new Map<string, Binding>(), params = fn.params.map((name, i): Instruction => {
      const reg = this.reg();
      scope.set(name, { reg });
      return { op: "param", def: reg, uses: [], index: firstArgument + i };
    });
    this.scopes = [scope];
    this.statements(fn.body);
    if (this.list[this.list.length - 1]?.op !== "return") this.leave(null);
    const list = [...params, ...this.entry, ...this.list];
    return {
      name: fn.name, list, again: this.again, floats: new Array<boolean>(this.registers).fill(false),
      depths: [...new Array<number>(params.length + this.entry.length).fill(0), ...this.depths],
    };
  }

  private reg(): Reg { this.registers += 1; return this.registers - 1; }
  private emit(i: Instruction): void { this.list.push(i); this.depths.push(this.depth); }
  private define(make: (def: Reg) => Instruction): Reg { const def = this.reg(); this.emit(make(def)); return def; }
  private fresh(): string { this.label += 1; return `.L_num_${this.prefix}_${this.label}`; }
  private place(name: string): void { this.emit({ op: "label", def: null, uses: [], name }); }
  private jump(to: string): void { this.emit({ op: "jump", def: null, uses: [], to }); }
  private move(def: Reg, from: Reg): void { this.emit({ op: "copy", def, uses: [from] }); }

  /** Gives a variable the value of an expression. */
  private assign(to: Reg, node: IRNode): void {
    const constant = this.constant(node);
    if (constant !== null) this.emit({ op: "integer", def: to, uses: [], value: constant }); else this.move(to, this.value(node));
  }

  private integer(value: number): Reg {
    const known = this.depth > 0 ? this.steady.get(value) : undefined;
    if (known !== undefined) return known;
    const def = this.reg(), make: Instruction = { op: "integer", def, uses: [], value };
    this.again.set(def, make);
    if (this.depth > 0) { this.entry.push(make); this.steady.set(value, def); } else this.emit(make);
    return def;
  }
  private binary(op: IntegerOp, a: Reg, b: Reg): Reg { return this.define((def) => ({ op: "binary", def, uses: [a, b], with: op })); }
  private shift(op: "lsl" | "asr" | "lsr", a: Reg, by: number): Reg { return by === 0 ? a : this.define((def) => ({ op: "shift", def, uses: [a], with: op, by })); }
  private plus(a: Reg, constant: number): Reg {
    if (constant === 0) return a;
    return isAddImmediate(constant) ? this.define((def) => ({ op: "addImmediate", def, uses: [a], value: constant })) : this.binary("add", a, this.integer(constant));
  }

  private binding(name: string): Binding | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) { const known = this.scopes[i]!.get(name); if (known) return known; }
    return null;
  }
  private outside(name: string): WordName { return this.context.name(name) ?? refuse(`name ${name}`); }

  /** Its value when no register is needed to know it. */
  private constant(node: IRNode): number | null {
    switch (node.kind) {
      case "Literal": return Number.isSafeInteger(node.value) ? node.value + 0 : refuse(`literal ${node.value}`);
      case "BooleanLiteral": return node.value ? 1 : 0;
      case "UndefinedLiteral": return UNDEFINED;
      case "NullLiteral": return NULL;
      case "Identifier": {
        if (node.name === "undefined") return UNDEFINED;
        const known = this.binding(node.name);
        if (known) return "constant" in known ? known.constant : null;
        const meaning = this.context.name(node.name);
        return meaning?.kind === "constant" ? meaning.value : null;
      }
      case "Binary": {
        if (node.op !== "add" && node.op !== "sub" && node.op !== "mul") return null;
        const a = this.constant(node.left), b = a === null ? null : this.constant(node.right);
        if (a === null || b === null) return null;
        const value = node.op === "add" ? a + b : node.op === "sub" ? a - b : a * b;
        return Number.isSafeInteger(value) ? value + 0 : null;
      }
      default: return null;
    }
  }
  /** node = rest + constant. */
  private parts(node: IRNode): { readonly rest: IRNode; readonly constant: number } {
    if (node.kind === "Binary" && (node.op === "add" || node.op === "sub")) {
      const right = this.constant(node.right), left = node.op === "add" ? this.constant(node.left) : null;
      const constant = right ?? left;
      if (constant !== null) {
        const inner = this.parts(right !== null ? node.left : node.right), sum = inner.constant + (node.op === "sub" ? -constant : constant);
        if (Number.isSafeInteger(sum)) return { rest: inner.rest, constant: sum };
      }
    }
    return { rest: node, constant: 0 };
  }
  /** node = value << by. */
  private scaled(node: IRNode): { readonly value: IRNode; readonly by: number } | null {
    if (node.kind !== "Binary" || (node.op !== "shl" && node.op !== "mul")) return null;
    const right = this.constant(node.right);
    if (right === null) return null;
    const by = node.op === "shl" ? right : right > 0 ? log2(right) : -1;
    return by >= 0 && by < 64 ? { value: node.left, by } : null;
  }

  private value(node: IRNode): Reg {
    const constant = this.constant(node);
    if (constant !== null) return this.integer(constant);
    switch (node.kind) {
      case "Identifier": {
        const known = this.binding(node.name);
        if (known && "reg" in known) return known.reg;
        const meaning = this.outside(node.name);
        if (meaning.kind === "constant") return this.integer(meaning.value);
        return this.define((def) => ({ op: "loadModule", def, uses: [], module: { name: meaning.label, type: "number", mode: "raw", constant: false } }));
      }
      case "Binary": return this.operation(node);
      case "Unary": switch (node.op) {
        case "not": { const a = this.value(node.operand); return this.define((def) => ({ op: "set", def, uses: [a], test: { kind: "immediate", value: 0 }, condition: "eq" })); }
        case "bnot": case "neg": { const a = this.value(node.operand), op = node.op === "neg" ? "neg" as const : "mvn" as const; return this.define((def) => ({ op: "unary", def, uses: [a], with: op })); }
        case "pos": return this.value(node.operand);
        default: return refuse(`operator ${node.op}`);
      }
      case "Conditional": {
        const out = this.reg(), other = this.fresh(), done = this.fresh();
        this.branch(node.condition, other, false);
        this.assign(out, node.consequent);
        this.jump(done);
        this.place(other);
        this.assign(out, node.alternate);
        this.place(done);
        return out;
      }
      case "Call": return this.call(node, true) ?? refuse("value of a call that gives none");
      default: return refuse(`expression ${node.kind}`);
    }
  }

  private operation(node: IRBinary): Reg {
    const { op, left, right } = node;
    if (op === "and" || op === "or") {
      const out = this.reg(), done = this.fresh();
      this.assign(out, left);
      this.emit({ op: "branch", def: null, uses: [out], test: { kind: "immediate", value: 0 }, condition: op === "and" ? "eq" : "ne", to: done });
      this.assign(out, right);
      this.place(done);
      return out;
    }
    if (CONDITIONS.has(op)) {
      const { test, uses, condition } = this.comparison(node);
      return this.define((def) => ({ op: "set", def, uses, test, condition }));
    }
    if (op === "add" || op === "sub") {
      const { rest, constant } = this.parts(node);
      if (rest !== node) return this.plus(this.value(rest), constant);
    }
    if (op === "add") {
      const shifted = this.scaled(right), flipped = shifted ? null : this.scaled(left), index = shifted ?? flipped;
      if (index && index.by > 0) {
        const first = this.value(shifted ? left : index.value), second = this.value(shifted ? index.value : right);
        const [base, x] = shifted ? [first, second] : [second, first];
        return this.define((def) => ({ op: "addShifted", def, uses: [base, x], shift: index.by }));
      }
    }
    const scaled = this.scaled(node);
    if (scaled) return this.shift("lsl", this.value(scaled.value), scaled.by);
    const constant = this.constant(right), a = this.value(left);
    if (constant !== null) {
      if ((op === "shr" || op === "ushr") && constant >= 0 && constant < 64) return this.shift(op === "shr" ? "asr" : "lsr", a, constant);
      const logic = op === "band" ? "and" as const : op === "bor" ? "orr" as const : op === "bxor" ? "eor" as const : null;
      if (logic && isLogicImmediate(constant)) return this.define((def) => ({ op: "logicImmediate", def, uses: [a], with: logic, value: constant }));
      const power = constant > 0 ? log2(constant) : -1;
      if ((op === "div" || op === "mod") && power >= 0) {
        if (power === 0) return op === "div" ? a : this.integer(0);
        // Truncates toward zero, as the division does: a negative word is moved up by 2^power - 1 first.
        const up = this.shift("lsr", this.shift("asr", a, 63), 64 - power), moved = this.binary("add", a, up);
        if (op === "div") return this.shift("asr", moved, power);
        const low = this.define((def) => ({ op: "logicImmediate", def, uses: [moved], with: "and", value: constant - 1 }));
        return this.binary("sub", low, up);
      }
    }
    const b = this.value(right);
    if (op === "mod") {
      const quotient = this.binary("sdiv", a, b);
      return this.define((def) => ({ op: "multiplyAdd", def, uses: [quotient, b, a], subtract: true }));
    }
    return this.binary(REGISTER_OPS.get(op) ?? refuse(`operator ${op}`), a, b);
  }

  private comparison(node: IRBinary): Comparison {
    const swap = this.constant(node.left) !== null && this.constant(node.right) === null;
    const [left, right] = swap ? [node.right, node.left] : [node.left, node.right], meaning = CONDITIONS.get(node.op)!;
    const { signed, unsigned } = swap ? CONDITIONS.get(meaning.mirror)! : meaning, condition = node.rawCompareSigned ? signed : unsigned;
    const constant = this.constant(right);
    if (constant === 0 && left.kind === "Binary" && left.op === "band" && (condition === "eq" || condition === "ne")) {
      const mask = this.constant(left.right);
      if (mask !== null && mask > 0 && isLogicImmediate(mask)) return { test: { kind: "mask", value: mask }, uses: [this.value(left.left)], condition };
    }
    const a = this.value(left);
    if (constant !== null && isAddImmediate(constant)) return { test: { kind: "immediate", value: constant }, uses: [a], condition };
    return { test: { kind: "integer" }, uses: [a, this.value(right)], condition };
  }
  /** Goes to `to` when the condition is `sense`, otherwise continues. */
  private branch(node: IRNode, to: string, sense: boolean): void {
    const settled = this.constant(node);
    if (settled !== null) { if ((settled !== 0) === sense) this.jump(to); return; }
    if (node.kind === "Unary" && node.op === "not") { this.branch(node.operand, to, !sense); return; }
    if (node.kind === "Binary" && (node.op === "and" || node.op === "or")) {
      if ((node.op === "and") === !sense) { this.branch(node.left, to, sense); this.branch(node.right, to, sense); return; }
      const skip = this.fresh();
      this.branch(node.left, skip, !sense);
      this.branch(node.right, to, sense);
      this.place(skip);
      return;
    }
    if (node.kind === "Binary" && CONDITIONS.has(node.op)) {
      const { test, uses, condition } = this.comparison(node);
      this.emit({ op: "branch", def: null, uses, test, condition: sense ? condition : INVERSE[condition], to });
      return;
    }
    this.emit({ op: "branch", def: null, uses: [this.value(node)], test: { kind: "immediate", value: 0 }, condition: sense ? "ne" : "eq", to });
  }

  private address(base: IRNode, offset: IRNode | undefined, bytes: number): { readonly uses: readonly Reg[]; readonly offset: number; readonly indexed: boolean; readonly shift: number } {
    const start = this.parts(base), move = offset ? this.parts(offset) : null, still = offset ? this.constant(offset) : 0;
    const constant = start.constant + (still ?? move!.constant), near = fitsAccess(constant, bytes);
    let reg = this.value(start.rest);
    if (still === null) {
      const { rest } = move!, scaled = this.scaled(rest) ?? { value: rest, by: 0 }, index = this.value(scaled.value);
      if (constant === 0 && (scaled.by === 0 || 2 ** scaled.by === bytes)) return { uses: [reg, index], offset: 0, indexed: true, shift: scaled.by };
      const from = reg;
      reg = this.define((def) => (scaled.by === 0 ? { op: "binary", def, uses: [from, index], with: "add" } : { op: "addShifted", def, uses: [from, index], shift: scaled.by }));
    }
    return near ? { uses: [reg], offset: constant, indexed: false, shift: 0 } : { uses: [this.plus(reg, constant)], offset: 0, indexed: false, shift: 0 };
  }

  private call(node: Extract<IRNode, { kind: "Call" }>, wanted: boolean): Reg | null {
    const { callee, args } = node;
    if (node.isNew || node.spreadArgs || node.explicitThis || node.thisArg || callee.kind !== "Identifier" || this.binding(callee.name)) refuse("form of the call");
    const { name } = callee, [first, second, third] = args, read = READS.get(name), write = WRITES.get(name);
    if (read && first && args.length <= 2) {
      if (read.float) refuse("a number that is not a word");
      const { uses, ...place } = this.address(first, second, read.bytes);
      return this.define((def) => ({ op: "load", def, uses, cell: read, ...place }));
    }
    if (write && first && second && third && args.length === 3) {
      if (write.float) refuse("a number that is not a word");
      const { uses, ...place } = this.address(first, second, write.bytes), value = this.value(third);
      this.emit({ op: "store", def: null, uses: [value, ...uses], cell: write, ...place });
      return wanted ? this.integer(0) : null;
    }
    if (name === NATIVE_TS_MEM_INTRINSICS.wordBytesNative) return this.integer(8);
    if (name === NATIVE_TS_MEM_INTRINSICS.addrNative && first) return this.value(first);
    if (name === NATIVE_TS_MEM_INTRINSICS.copyNative || name === NATIVE_TS_MEM_INTRINSICS.fillNative) {
      const uses = args.map((arg) => this.value(arg)), callee = this.context.external(name === NATIVE_TS_MEM_INTRINSICS.copyNative ? "memcpy" : "memset");
      this.emit({ op: "call", def: null, uses, callee, first: 0, host: true });
      return wanted ? this.integer(0) : null;
    }
    const fn = this.context.name(name) === null ? this.context.function(name) : undefined;
    if (!fn) return refuse(`call to ${name}`);
    const words = fn.ffi === undefined ? fn.rawLane === true && (fn.rawAbi === undefined || fn.rawAbi === "value") && fn.isAsync !== true && fn.bindsThis !== true && fn.restIndex === undefined : fn.ffi.kind === "lib";
    if (!words || args.length !== fn.params.length || args.length > this.machine.registers.generalArguments) refuse(`call to ${name}`);
    if (fn.ffi === undefined && this.frames.length < INLINE_DEPTH && this.list.length < INLINE_ROOM && !this.frames.some((frame) => frame.name === name)) {
      const { nodes, written } = survey(fn);
      if (nodes <= INLINE_NODES) return this.inline(fn, args, written, wanted);
    }
    const uses = args.map((arg) => this.value(arg)), def = wanted ? this.reg() : null;
    this.emit({ op: "call", def, uses, callee: this.context.symbol(name), first: FIRST_ARGUMENT });
    return def;
  }
  private inline(fn: IRFunctionDeclaration, args: readonly IRNode[], written: ReadonlySet<string>, wanted: boolean): Reg | null {
    const scope = new Map<string, Binding>();
    fn.params.forEach((name, i) => {
      const constant = written.has(name) ? null : this.constant(args[i]!);
      if (constant !== null) { scope.set(name, { constant }); return; }
      if (!written.has(name)) { scope.set(name, { reg: this.value(args[i]!) }); return; }
      const reg = this.reg();
      this.assign(reg, args[i]!);
      scope.set(name, { reg });
    });
    const outer = this.scopes, jumps = this.jumps.splice(0), out = wanted ? this.reg() : null, done = this.fresh();
    this.scopes = [scope];
    this.frames.push({ name: fn.name, out, done });
    this.statements(fn.body);
    if (out !== null && fn.body[fn.body.length - 1]?.kind !== "return") this.assign(out, NOTHING);
    this.frames.pop();
    this.scopes = outer;
    this.jumps.push(...jumps);
    this.place(done);
    return out;
  }

  private leave(value: IRNode | null): void {
    const frame = this.frames[this.frames.length - 1];
    if (frame) {
      if (frame.out !== null) this.assign(frame.out, value ?? NOTHING);
      else if (value) this.effect(value);
      this.jump(frame.done);
      return;
    }
    this.emit({ op: "return", def: null, uses: [this.value(value ?? NOTHING)] });
  }

  private statements(list: readonly TopLevelStmt[]): void {
    this.scopes.push(new Map());
    for (const s of list) {
      this.statement(s);
      if (s.kind === "return" || s.kind === "break" || s.kind === "continue") break;
    }
    this.scopes.pop();
  }
  private statement(s: TopLevelStmt): void {
    switch (s.kind) {
      case "decl": {
        const reg = this.reg();
        this.assign(reg, s.initializer);
        this.scopes[this.scopes.length - 1]!.set(s.name, { reg });
        return;
      }
      case "expr": this.effect(s.ir); return;
      case "return": this.leave(s.value ?? null); return;
      case "if": {
        const other = this.fresh();
        this.branch(s.condition, other, false);
        this.statements(s.then);
        if (s.else && s.else.length > 0) {
          const done = this.fresh();
          this.jump(done);
          this.place(other);
          this.statements(s.else);
          this.place(done);
        } else this.place(other);
        return;
      }
      case "while": this.loop(s.label, s.condition, s.body, null, true); return;
      case "doWhile": this.loop(s.label, s.condition, s.body, null, false); return;
      case "for": {
        this.scopes.push(new Map());
        for (const inner of s.init) this.statement(inner);
        this.loop(s.label, s.condition, s.body, s.update, true);
        this.scopes.pop();
        return;
      }
      case "break": case "continue": {
        const target = this.jumps.findLast((jump) => s.label === undefined || jump.label === s.label) ?? refuse("jump without a target");
        this.jump(s.kind === "break" ? target.exit : target.next);
        return;
      }
      default: refuse(`statement ${s.kind}`);
    }
  }
  private loop(label: string | undefined, condition: IRNode, body: readonly TopLevelStmt[], update: IRNode | null, before: boolean): void {
    const top = this.fresh(), next = this.fresh(), check = this.fresh(), exit = this.fresh();
    if (before) this.jump(check);
    this.depth += 1;
    this.place(top);
    this.jumps.push({ label, exit, next });
    this.statements(body);
    this.jumps.pop();
    this.place(next);
    if (update) this.effect(update);
    this.place(check);
    this.branch(condition, top, true);
    this.depth -= 1;
    this.place(exit);
  }

  private effect(node: IRNode): void {
    if (node.kind === "Call") { this.call(node, false); return; }
    if (node.kind !== "Assignment" && node.kind !== "PrefixIncDec" && node.kind !== "PostfixIncDec") { this.value(node); return; }
    if (node.target.kind !== "Identifier") refuse("assignment to a property");
    const { target, loc } = node, op = node.kind === "Assignment" ? node.op.slice(0, -"Assign".length) : node.op === "inc" ? "add" : "sub";
    const operand: IRNode = node.kind === "Assignment" ? node.value : { kind: "Literal", value: 1 };
    const compound = op === "" || node.op === "assign" ? null : REGISTER_OPS.has(op) ? op : refuse(`operator ${node.op}`);
    const value: IRNode = compound === null ? operand : { kind: "Binary", op: compoundOp(compound), left: target, right: operand, loc };
    const known = this.binding(target.name);
    if (known) { if ("constant" in known) refuse("assignment to a constant"); this.assign(known.reg, value); return; }
    const meaning = this.outside(target.name);
    if (meaning.kind === "constant") refuse("assignment to a constant");
    this.emit({ op: "storeModule", def: null, uses: [this.value(value)], module: { name: meaning.label, type: "number", mode: "raw", constant: false } });
  }
}

const COMPOUND = new Map<string, IRBinary["op"]>([
  ["add", "add"], ["sub", "sub"], ["mul", "mul"], ["div", "div"], ["band", "band"], ["bor", "bor"], ["bxor", "bxor"], ["shl", "shl"], ["shr", "shr"], ["ushr", "ushr"],
]);
function compoundOp(op: string): IRBinary["op"] { return COMPOUND.get(op) ?? refuse(`operator ${op}`); }

const NO_FLOATS: ReadonlyMap<string, readonly boolean[]> = new Map();

/** The instructions of the function, without its label, or why it keeps the general emission. `entry`: called with nothing before its arguments. */
export function emitWords(fn: IRFunctionDeclaration, entry: boolean, prefix: string, macho: boolean, context: WordContext, machine: Machine): readonly string[] | string {
  const symbols: Symbols = { macho, module: (variable) => variable.name, function: (name) => name, numberFromDouble: "", textLength: "", textByte: "", outside: (name) => name, text: () => "", host: context.host };
  try {
    return machine.emitFunction(prefix, allocate(new Words(context, prefix, machine).function(fn, entry ? 0 : FIRST_ARGUMENT), NO_FLOATS, machine.registers), symbols);
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    throw error;
  }
}
