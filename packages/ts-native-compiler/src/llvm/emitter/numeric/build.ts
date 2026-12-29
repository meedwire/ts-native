/**
 * Reads a function of the IR into the typed tree of the lane, or says why it cannot.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Everything not listed here is refused, never guessed: the function then keeps the general emission.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS, NATIVE_TS_STRING_INTRINSICS } from "../../../features/ts/catalog.ts";
import {
  newTarget, newVariable, numberOf, read, VALUE,
  type ArithmeticOp, type BitOp, type CompareOp, type Expression, type MathOp, type MemoryCell, type ModuleVariable, type NumericFunction, type Outside,
  type Statement, type Target, type ValueType, type Variable,
} from "./tree.ts";

export class Refusal extends Error {}
function refuse(reason: string): never { throw new Refusal(reason); }

/** What a module-level name means inside the lane. */
export type ModuleMeaning = { readonly kind: "constant"; readonly value: number } | { readonly kind: "variable"; readonly variable: ModuleVariable; readonly writable: boolean };

const MAX_NODES = 4000;
const cell = (bytes: 1 | 2 | 4 | 8, signed: boolean, float = false): MemoryCell => ({ bytes, signed, float });
export const READS = new Map<string, MemoryCell>([
  [NATIVE_TS_MEM_INTRINSICS.readU8Native, cell(1, false)], [NATIVE_TS_MEM_INTRINSICS.readI8Native, cell(1, true)],
  [NATIVE_TS_MEM_INTRINSICS.readU16Native, cell(2, false)], [NATIVE_TS_MEM_INTRINSICS.readI16Native, cell(2, true)],
  [NATIVE_TS_MEM_INTRINSICS.readU32Native, cell(4, false)], [NATIVE_TS_MEM_INTRINSICS.readI32Native, cell(4, true)],
  [NATIVE_TS_MEM_INTRINSICS.readUsizeNative, cell(8, false)],
  [NATIVE_TS_MEM_INTRINSICS.readF32Native, cell(4, true, true)], [NATIVE_TS_MEM_INTRINSICS.readF64Native, cell(8, true, true)],
]);
export const WRITES = new Map<string, MemoryCell>([
  [NATIVE_TS_MEM_INTRINSICS.writeU8Native, cell(1, false)], [NATIVE_TS_MEM_INTRINSICS.writeI8Native, cell(1, true)],
  [NATIVE_TS_MEM_INTRINSICS.writeU16Native, cell(2, false)], [NATIVE_TS_MEM_INTRINSICS.writeI16Native, cell(2, true)],
  [NATIVE_TS_MEM_INTRINSICS.writeU32Native, cell(4, false)], [NATIVE_TS_MEM_INTRINSICS.writeI32Native, cell(4, true)],
  [NATIVE_TS_MEM_INTRINSICS.writeUsizeNative, cell(8, false)],
  [NATIVE_TS_MEM_INTRINSICS.writeF32Native, cell(4, true, true)], [NATIVE_TS_MEM_INTRINSICS.writeF64Native, cell(8, true, true)],
]);
const RANGES = new Map<string, "memcpy" | "memset">([[NATIVE_TS_MEM_INTRINSICS.copyNative, "memcpy"], [NATIVE_TS_MEM_INTRINSICS.fillNative, "memset"]]);
const MATH = new Map<string, MathOp>([
  ["floor", "floor"], ["ceil", "ceil"], ["trunc", "trunc"], ["abs", "abs"], ["sqrt", "sqrt"], ["min", "min"], ["max", "max"],
  ["__ntsc_math_abs", "abs"], ["__ntsc_math_sqrt", "sqrt"], ["__ntsc_math_trunc", "trunc"],
]);
const ARITHMETIC: ReadonlyMap<string, ArithmeticOp> = new Map([["add", "add"], ["sub", "sub"], ["mul", "mul"], ["div", "div"], ["mod", "mod"]]);
const BITS: ReadonlyMap<string, BitOp> = new Map([["band", "and"], ["bor", "or"], ["bxor", "xor"], ["shl", "shl"], ["shr", "shr"], ["ushr", "ushr"]]);
const COMPARES: ReadonlyMap<string, CompareOp> = new Map([
  ["lt", "lt"], ["le", "le"], ["gt", "gt"], ["ge", "ge"], ["eq", "eq"], ["ne", "ne"], ["strictEq", "eq"], ["strictNe", "ne"],
]);

function arithmeticOf(op: ArithmeticOp, a: number, b: number): number {
  switch (op) { case "add": return a + b; case "sub": return a - b; case "mul": return a * b; case "div": return a / b; case "mod": return a % b; }
}
function bitsOf(op: BitOp, a: number, b: number): number {
  switch (op) { case "and": return a & b; case "or": return a | b; case "xor": return a ^ b; case "shl": return a << b; case "shr": return a >> b; case "ushr": return a >>> b; }
}

/** The value of an initializer made of literals and other constants, or null. */
export function constantOf(node: IRNode, meaning: (name: string) => ModuleMeaning | null): number | null {
  switch (node.kind) {
    case "Literal": return typeof node.value === "number" ? node.value : null;
    case "Identifier": { const known = meaning(node.name); return known?.kind === "constant" ? known.value : null; }
    case "Unary": {
      const value = node.op === "neg" || node.op === "bnot" || node.op === "pos" ? constantOf(node.operand, meaning) : null;
      return value === null ? null : node.op === "neg" ? -value : node.op === "bnot" ? ~value : value;
    }
    case "Binary": {
      const arithmetic = ARITHMETIC.get(node.op), bit = BITS.get(node.op);
      if (!arithmetic && !bit) return null;
      const a = constantOf(node.left, meaning), b = a === null ? null : constantOf(node.right, meaning);
      if (a === null || b === null) return null;
      return arithmetic ? arithmeticOf(arithmetic, a, b) : bitsOf(bit!, a, b);
    }
    default: return null;
  }
}

function typeOf(hint: string | undefined): ValueType {
  switch (hint) {
    case "number": case "fractional-number": return "number";
    case "boolean": case "string": case "array": return hint;
    default: return "value";
  }
}
/** An array comes back as a Value: only the entry of a function checks that one is there. */
export function resultOf(fn: IRFunctionDeclaration): ValueType { const type = typeOf(fn.returnType); return type === "array" ? "value" : type; }
const special = (value: number): Expression => ({ kind: "special", type: "value", value, range: null });

interface Jump { readonly label: string | undefined; readonly exit: Target; readonly next: Target | null }

export interface BuildContext {
  readonly function: (name: string) => IRFunctionDeclaration | undefined;
  readonly module: (name: string) => ModuleMeaning | null;
  /** A function that is not in the lane but can be called from it. */
  readonly outside: (name: string) => { readonly fn: IRFunctionDeclaration; readonly type: ValueType; readonly callee: Outside } | null;
}

class Builder {
  private readonly scopes: Map<string, Variable>[] = [new Map()];
  private readonly jumps: Jump[] = [];
  private nodes = 0;
  constructor(private readonly context: BuildContext) {}

  function(fn: IRFunctionDeclaration): NumericFunction {
    if (new Set(fn.params).size !== fn.params.length) refuse("repeated parameter");
    const params = fn.params.map((name, i) => this.declare(name, typeOf(fn.paramTypes?.[i])));
    const result = fn.returnType === "undefined" ? null : resultOf(fn);
    this.result = result;
    const body = this.statements(fn.body);
    if (result === "value" && !this.ends(body)) body.push({ kind: "return", value: special(VALUE.undefined) });
    if (result !== null && !this.ends(body)) refuse("may end without a value");
    return { name: fn.name, params, result, body, resultRange: null, resultSignedZero: false, completes: false, external: false };
  }
  private result: ValueType | null = null;

  private ends(body: readonly Statement[]): boolean {
    const last = body[body.length - 1];
    if (last === undefined) return false;
    if (last.kind === "return") return true;
    if (last.kind === "if") return this.ends(last.then) && this.ends(last.otherwise);
    return last.kind === "block" && last.exit === null && this.ends(last.body);
  }

  private declare(name: string, type: ValueType): Variable {
    const variable = newVariable(name, type);
    this.scopes[this.scopes.length - 1]!.set(name, variable);
    return variable;
  }
  private local(name: string): Variable | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) { const v = this.scopes[i]!.get(name); if (v) return v; }
    return null;
  }
  private scoped<T>(body: () => T): T {
    this.scopes.push(new Map());
    try { return body(); } finally { this.scopes.pop(); }
  }

  private statements(list: readonly TopLevelStmt[]): Statement[] {
    return this.scoped(() => list.flatMap((s) => this.statement(s)));
  }

  private statement(s: TopLevelStmt): Statement[] {
    if (s.rawLane === true) refuse("raw module");
    switch (s.kind) {
      case "decl": {
        const value = this.expression(s.initializer);
        return [{ kind: "set", variable: this.declare(s.name, value.type), value }];
      }
      case "expr": return this.effect(s.ir);
      case "return": {
        if (this.result === "value") return [{ kind: "return", value: s.value ? this.typed(this.expression(s.value), "value") : special(VALUE.undefined) }];
        const value = s.value && s.value.kind !== "UndefinedLiteral" ? this.expression(s.value) : null;
        if ((value?.type ?? null) !== this.result) refuse("type of the returned value");
        return [{ kind: "return", value }];
      }
      case "if": return [{ kind: "if", condition: this.truth(s.condition), then: this.statements(s.then), otherwise: this.statements(s.else ?? []) }];
      case "while": return [this.loop(s.label, () => ({ before: this.truth(s.condition), update: () => [], after: () => null }), s.body)];
      case "doWhile": return [this.loop(s.label, () => ({ before: null, update: () => [], after: () => this.truth(s.condition) }), s.body)];
      case "for": return this.scoped(() => {
        const init = s.init.flatMap((inner) => this.statement(inner));
        return [...init, this.loop(s.label, () => ({ before: this.truth(s.condition), update: () => (s.update ? this.effect(s.update) : []), after: () => null }), s.body)];
      });
      case "break": case "continue": {
        for (let i = this.jumps.length - 1; i >= 0; i--) {
          const jump = this.jumps[i]!;
          if (s.label !== undefined ? jump.label !== s.label : s.kind === "continue" && jump.next === null) continue;
          return [{ kind: "jump", target: s.kind === "break" ? jump.exit : jump.next ?? refuse("continue of a switch") }];
        }
        return refuse("jump without a target");
      }
      case "switch": {
        const subject = this.expression(s.discriminant), held = newVariable("switch", subject.type), exit = newTarget();
        const targets = s.clauses.map(() => newTarget());
        const tests: Statement[] = s.clauses.flatMap((clause, i): Statement[] => clause.type === "default" ? [] : [{
          kind: "if", condition: this.compare("eq", read(held), this.expression(clause.value)), then: [{ kind: "jump", target: targets[i]! }], otherwise: [],
        }]);
        const fallback = s.clauses.findIndex((clause) => clause.type === "default");
        let body: Statement[] = [...tests, { kind: "jump", target: fallback < 0 ? exit : targets[fallback]! }];
        this.jumps.push({ label: s.label, exit, next: null });
        this.scoped(() => {
          s.clauses.forEach((clause, i) => { body = [{ kind: "block", body, exit: targets[i]! }, ...clause.body.flatMap((inner) => this.statement(inner))]; });
        });
        this.jumps.pop();
        return [{ kind: "set", variable: held, value: subject }, { kind: "block", body, exit }];
      }
      default: return refuse(`statement ${s.kind}`);
    }
  }

  private loop(label: string | undefined, parts: () => { before: Expression | null; update: () => Statement[]; after: () => Expression | null }, body: readonly TopLevelStmt[]): Statement {
    const exit = newTarget(), next = newTarget(), { before, update, after } = parts();
    this.jumps.push({ label, exit, next });
    const inner = this.statements(body);
    this.jumps.pop();
    return { kind: "loop", before: before?.kind === "boolean" && before.value ? null : before, body: inner, update: update(), after: after(), exit, next };
  }

  /** An expression evaluated for its effect. */
  private effect(node: IRNode): Statement[] {
    if (node.kind === "Assignment" || node.kind === "PrefixIncDec" || node.kind === "PostfixIncDec") return [this.assignment(node)];
    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      const write = WRITES.get(node.callee.name);
      if (write) {
        const [base, offset, value] = node.args;
        if (!base || !offset || !value || node.args.length !== 3) refuse("arguments of a memory write");
        return [{ kind: "store", cell: write, base: this.number(base), offset: this.number(offset), value: this.number(value) }];
      }
      const range = RANGES.get(node.callee.name);
      if (range) {
        if (node.args.length !== 3) refuse("arguments of a memory range");
        return [{ kind: "range", callee: range, args: node.args.map((arg) => this.number(arg)) }];
      }
      const { name } = node.callee, fn = this.local(name) ? undefined : this.context.function(name);
      if (fn?.returnType === "undefined") return [{ kind: "run", callee: fn.name, args: this.args(fn, node) }];
      if (!fn && !this.local(name) && !READS.has(name) && this.context.outside(name)?.fn.returnType === "undefined") return [{ kind: "evaluate", value: this.outside(name, node) }];
    }
    if (node.kind === "Binary" && (node.op === "and" || node.op === "or")) {
      const condition = this.truth(node.left), then = this.effect(node.right);
      return [{ kind: "if", condition, then: node.op === "and" ? then : [], otherwise: node.op === "or" ? then : [] }];
    }
    if (node.kind === "Conditional") return [{ kind: "if", condition: this.truth(node.condition), then: this.effect(node.consequent), otherwise: this.effect(node.alternate) }];
    return [{ kind: "evaluate", value: this.expression(node) }];
  }

  private assignment(node: Extract<IRNode, { kind: "Assignment" | "PrefixIncDec" | "PostfixIncDec" }>): Statement {
    if (node.target.kind !== "Identifier") refuse("assignment to a property");
    const { name } = node.target, variable = this.local(name), meaning = variable ? null : this.context.module(name);
    const module = meaning?.kind === "variable" && meaning.writable ? meaning.variable : null;
    if (!variable && !module) refuse(`assignment to ${name}`);
    const current = (): Expression => this.typed(variable ? read(variable) : { kind: "module", type: module!.type, module: module!, range: null }, "number");
    let value: Expression;
    if (node.kind !== "Assignment") value = this.arithmetic(node.op === "inc" ? "add" : "sub", current(), numberOf(1));
    else if (node.op === "assign") value = this.expression(node.value);
    else {
      const op = node.op.slice(0, -"Assign".length), arithmetic = ARITHMETIC.get(op), bit = BITS.get(op), left = current(), right = this.number(node.value);
      value = arithmetic ? this.arithmetic(arithmetic, left, right) : bit ? this.bits(bit, left, right) : refuse(`operator ${node.op}`);
    }
    value = this.typed(value, variable ? variable.type : module!.type);
    return variable ? { kind: "set", variable, value } : { kind: "setModule", module: module!, value };
  }

  private args(fn: IRFunctionDeclaration, node: Extract<IRNode, { kind: "Call" }>): Expression[] {
    if (node.isNew || node.spreadArgs || node.explicitThis || node.thisArg) refuse("form of the call");
    if (node.args.length > fn.params.length) refuse(`arguments of ${fn.name}`);
    return fn.params.map((_, i) => {
      const arg = node.args[i];
      return this.typed(arg ? this.expression(arg) : special(VALUE.undefined), typeOf(fn.paramTypes?.[i]));
    });
  }
  /** What it is not given is left for the general version to see as undefined. */
  private outside(name: string, node: Extract<IRNode, { kind: "Call" }>): Expression {
    const { type, callee } = this.context.outside(name) ?? refuse(`call to ${name}`);
    if (node.args.length > callee.params) refuse(`arguments of ${name}`);
    for (const at of callee.reals) if (at >= node.args.length) refuse(`arguments of ${name}`);
    const args = node.args.map((arg, i) => { const e = this.expression(arg); return callee.reals.includes(i) ? this.typed(e, "number") : e; });
    return { kind: "outside", type, callee, args, range: null };
  }

  /** `e` as a `type`: anything can be kept as a Value, and a Value is nothing else. */
  private typed(e: Expression, type: ValueType): Expression {
    return e.type === type ? e : type === "value" ? { kind: "toValue", type, value: e, range: null } : refuse(`${e.type} where ${type} is expected`);
  }
  private number(node: IRNode): Expression { return this.typed(this.expression(node), "number"); }

  private arithmetic(op: ArithmeticOp, left: Expression, right: Expression): Expression {
    if (left.kind === "number" && right.kind === "number") return numberOf(arithmeticOf(op, left.value, right.value));
    return { kind: "arithmetic", type: "number", op, left, right, range: null };
  }
  private bits(op: BitOp, left: Expression, right: Expression): Expression {
    if (left.kind === "number" && right.kind === "number") return numberOf(bitsOf(op, left.value, right.value));
    return { kind: "bits", type: "number", op, left, right, range: null };
  }
  private compare(op: CompareOp, left: Expression, right: Expression): Expression {
    if (left.type !== right.type || left.kind === "special" || (left.type !== "number" && !(left.type === "boolean" && (op === "eq" || op === "ne")))) refuse(`${left.type} ${op} ${right.type}`);
    return { kind: "compare", type: "boolean", op, left, right, range: null };
  }

  /** `===` between a Value and `null` or `undefined`, which are one word each. */
  private isSpecial(op: "eq" | "ne", left: Expression, right: Expression): Expression | null {
    const [value, other] = left.kind === "special" ? [right, left] : [left, right];
    return other.kind === "special" && value.type === "value" ? { kind: "compare", type: "boolean", op, left: value, right: other, range: null } : null;
  }

  /** A condition: a boolean, or a number that is neither zero nor NaN. */
  private truth(node: IRNode): Expression {
    if (node.kind === "Binary" && (node.op === "and" || node.op === "or")) {
      return { kind: "logic", type: "boolean", op: node.op, left: this.truth(node.left), right: this.truth(node.right), range: null };
    }
    if (node.kind === "Unary" && node.op === "not") return { kind: "not", type: "boolean", value: this.truth(node.operand), range: null };
    const e = this.expression(node);
    if (e.type === "boolean") return e;
    const nonzero = this.compare("ne", e, numberOf(0));
    if (e.kind === "bits" || (e.kind === "load" && !e.cell.float) || e.kind === "textLength" || e.kind === "arrayLength") return nonzero;
    const held = e.kind === "variable" ? e.variable : newVariable("condition", "number");
    const test: Expression = { kind: "logic", type: "boolean", op: "and", left: this.compare("ne", read(held), numberOf(0)), right: this.compare("eq", read(held), read(held)), range: null };
    return e.kind === "variable" ? test : { kind: "block", type: "boolean", body: [{ kind: "set", variable: held, value: e }], exit: null, value: test, range: null };
  }

  private expression(node: IRNode): Expression {
    this.nodes += 1;
    if (this.nodes > MAX_NODES) refuse("too large");
    switch (node.kind) {
      case "Literal": return typeof node.value === "number" ? numberOf(node.value) : refuse("literal");
      case "BooleanLiteral": return { kind: "boolean", type: "boolean", value: node.value, range: null };
      case "StringLiteral": return { kind: "text", type: "string", value: node.value, range: null };
      case "NullLiteral": return special(VALUE.null);
      case "UndefinedLiteral": return special(VALUE.undefined);
      case "Identifier": {
        const variable = this.local(node.name);
        if (variable) return read(variable);
        if (node.name === "undefined") return special(VALUE.undefined);
        const meaning = this.context.module(node.name) ?? refuse(`name ${node.name}`);
        return meaning.kind === "constant" ? numberOf(meaning.value) : { kind: "module", type: meaning.variable.type, module: meaning.variable, range: null };
      }
      case "Binary": {
        const arithmetic = ARITHMETIC.get(node.op), bit = BITS.get(node.op), compare = COMPARES.get(node.op);
        if (arithmetic) return this.arithmetic(arithmetic, this.number(node.left), this.number(node.right));
        if (bit) return this.bits(bit, this.number(node.left), this.number(node.right));
        if (compare) {
          const left = this.expression(node.left), right = this.expression(node.right);
          return (node.op === "strictEq" || node.op === "strictNe" ? this.isSpecial(node.op === "strictEq" ? "eq" : "ne", left, right) : null) ?? this.compare(compare, left, right);
        }
        if (node.op !== "and" && node.op !== "or") refuse(`operator ${node.op}`);
        return { kind: "logic", type: "boolean", op: node.op, left: this.typed(this.expression(node.left), "boolean"), right: this.typed(this.expression(node.right), "boolean"), range: null };
      }
      case "Unary": switch (node.op) {
        case "not": return this.truth(node);
        case "pos": return this.number(node.operand);
        case "bnot": return this.bits("xor", this.number(node.operand), numberOf(-1));
        case "neg": { const value = this.number(node.operand); return value.kind === "number" ? numberOf(-value.value) : { kind: "negate", type: "number", value, range: null }; }
        default: return refuse(`operator ${node.op}`);
      }
      case "Conditional": {
        const condition = this.truth(node.condition), then = this.expression(node.consequent), otherwise = this.expression(node.alternate);
        const type = then.type === otherwise.type ? then.type : "value";
        return { kind: "choose", type, condition, then: this.typed(then, type), otherwise: this.typed(otherwise, type), range: null };
      }
      case "Assignment": case "PrefixIncDec": case "PostfixIncDec": {
        const set = this.assignment(node);
        if (set.kind !== "set") return refuse("value of a module assignment");
        if (node.kind !== "PostfixIncDec") return { kind: "block", type: set.variable.type, body: [set], exit: null, value: read(set.variable), range: null };
        const before = newVariable(`${set.variable.name}$`, "number");
        return { kind: "block", type: "number", body: [{ kind: "set", variable: before, value: read(set.variable) }, set], exit: null, value: read(before), range: null };
      }
      case "MemberAccess": {
        if (node.receiverType !== "array") refuse("property");
        const array = this.typed(this.expression(node.object), "array");
        if (!node.computed) return node.property === "length" ? { kind: "arrayLength", type: "number", array, range: null } : refuse("property of an array");
        return typeof node.property === "string" ? refuse("property of an array")
          // The IR does not say what the array holds. A text can only be used as one, so any other element is refused where it is used.
          : { kind: "element", type: "string", array, index: this.number(node.property), range: null };
      }
      case "Call": return this.call(node);
      default: return refuse(`expression ${node.kind}`);
    }
  }

  private call(node: Extract<IRNode, { kind: "Call" }>): Expression {
    const { callee, thisArg } = node;
    if (node.isNew || node.spreadArgs || node.explicitThis || (thisArg && !(thisArg.kind === "Identifier" && thisArg.name === "Math"))) refuse("form of the call");
    const math = callee.kind === "MemberAccess" && callee.object.kind === "Identifier" && callee.object.name === "Math" && typeof callee.property === "string"
      ? MATH.get(callee.property) : callee.kind === "Identifier" ? (callee.name.startsWith("__ntsc_math_") ? MATH.get(callee.name) : undefined) : undefined;
    if (math) {
      if (this.local("Math") || node.args.length !== (math === "min" || math === "max" ? 2 : 1)) refuse(`Math.${math}`);
      return { kind: "math", type: "number", op: math, args: node.args.map((arg) => this.number(arg)), range: null };
    }
    if (callee.kind !== "Identifier" || thisArg || this.local(callee.name)) refuse("computed call");
    const { name } = callee, [first, second] = node.args, cellRead = READS.get(name);
    if (cellRead) {
      if (!first || node.args.length > 2) refuse("arguments of a memory read");
      return { kind: "load", type: "number", cell: cellRead, base: this.number(first), offset: second ? this.number(second) : numberOf(0), range: null };
    }
    // The lane is of processors with words of 64 bits.
    if (name === NATIVE_TS_MEM_INTRINSICS.wordBytesNative) return numberOf(8);
    if (name === NATIVE_TS_STRING_INTRINSICS.byteLengthApi && first) return { kind: "textLength", type: "number", text: this.typed(this.expression(first), "string"), verified: true, range: null };
    if (name === NATIVE_TS_STRING_INTRINSICS.byteAtApi && first && second) {
      return { kind: "textByte", type: "number", text: this.typed(this.expression(first), "string"), index: this.number(second), verified: true, inside: true, range: null };
    }
    const fn = this.context.function(name);
    if ((fn ?? this.context.outside(name)?.fn)?.returnType === "undefined") refuse("value of a function that returns nothing");
    if (!fn) return this.outside(name, node);
    return { kind: "call", type: resultOf(fn), callee: name, args: this.args(fn, node), range: null };
  }
}

export function buildFunction(fn: IRFunctionDeclaration, context: BuildContext): NumericFunction { return new Builder(context).function(fn); }
