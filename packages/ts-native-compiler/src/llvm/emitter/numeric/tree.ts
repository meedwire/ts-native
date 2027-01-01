/**
 * The typed tree of a numeric function: unique variables, resolved calls, structured control flow.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows neither the IR it came from nor registers and assembly.
 */
import { TOP, type Range } from "./range.ts";

/** The Values that are one word and no number. */
export const VALUE = { undefined: 0x02, null: 0x0a, false: 0x12, true: 0x1a, nan: 0x22, infinity: 0x2a, negativeInfinity: 0x32 } as const;
/** `value`: any Value, which the lane only keeps, passes on and compares with `null` and `undefined`. */
export type ValueType = "number" | "boolean" | "string" | "array" | "value";
export type ArithmeticOp = "add" | "sub" | "mul" | "div" | "mod";
export type BitOp = "and" | "or" | "xor" | "shl" | "shr" | "ushr";
export type CompareOp = "lt" | "le" | "gt" | "ge" | "eq" | "ne";
export type MathOp = "floor" | "ceil" | "trunc" | "abs" | "sqrt" | "min" | "max";

export interface Variable {
  readonly id: number;
  readonly name: string;
  readonly type: ValueType;
  /** Every value the variable holds (join of its writes), after the analysis. */
  range: Range | null;
  /** Number of `set` statements; a parameter starts at one. */
  writes: number;
  /** The value of the only write, when there is just one and it is not a parameter. */
  source: Expression | null;
  /** The sign of a zero in it can be observed. */
  signedZero: boolean;
  /** It ends up in an address, an index or a bit operation. */
  integral: boolean;
}

/**
 * A module-level variable. `raw`: a constant integer, checked and published by the program's entry; `value`: read and
 * written as a Value.
 */
export interface ModuleVariable {
  readonly name: string;
  readonly type: ValueType;
  readonly mode: "raw" | "value";
  /** Nothing writes it after its declaration. */
  readonly constant: boolean;
  /** An address of C that no number holds may be in it (`mayBeIn` of `foreign-values.ts`): the entries check that none is, and so does each read. */
  readonly guarded?: true;
}
/** The program checks and publishes it after its declaration, and the lane relies on that. */
export function isPublished(module: ModuleVariable): boolean { return module.constant && (module.mode === "raw" || module.type === "string" || module.type === "array"); }

/** Where a `break`/`continue`/early return of an inlined body lands. */
export interface Target { readonly id: number }

export interface MemoryCell { readonly bytes: 1 | 2 | 4 | 8; readonly signed: boolean; readonly float: boolean }

interface Typed {
  readonly type: ValueType;
  /** Join of the values seen here, after the analysis. */
  range: Range | null;
}
export type Expression = Typed & (
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "boolean"; readonly value: boolean }
  | { readonly kind: "variable"; readonly variable: Variable }
  | { readonly kind: "module"; readonly module: ModuleVariable }
  | { readonly kind: "arithmetic"; readonly op: ArithmeticOp; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "bits"; readonly op: BitOp; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "negate"; readonly value: Expression }
  | { readonly kind: "compare"; readonly op: CompareOp; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "logic"; readonly op: "and" | "or"; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "not"; readonly value: Expression }
  | { readonly kind: "choose"; readonly condition: Expression; readonly then: Expression; readonly otherwise: Expression }
  | { readonly kind: "load"; readonly cell: MemoryCell; readonly base: Expression; readonly offset: Expression }
  | { readonly kind: "textLength"; readonly text: Expression; /** The value is known to be a string. */ verified: boolean }
  | { readonly kind: "textByte"; readonly text: Expression; readonly index: Expression; verified: boolean; /** Proven inside the text. */ inside: boolean }
  | { readonly kind: "arrayLength"; readonly array: Expression }
  | { readonly kind: "element"; readonly array: Expression; readonly index: Expression }
  | { readonly kind: "math"; readonly op: MathOp; readonly args: readonly Expression[] }
  | { readonly kind: "call"; readonly callee: string; readonly args: readonly Expression[] }
  /** A call to the general version of a function that is not in the lane: `null` for what it is not given. */
  | { readonly kind: "outside"; readonly callee: Outside; readonly args: readonly Expression[] }
  /** `null` and `undefined`. */
  | { readonly kind: "special"; readonly value: number }
  | { readonly kind: "text"; readonly value: string }
  /** The Value of something the lane holds in another form. */
  | { readonly kind: "toValue"; readonly value: Expression }
  /** Statements, then a value. `exit` is where an early return of an inlined body goes. */
  | { readonly kind: "block"; readonly body: readonly Statement[]; readonly exit: Target | null; readonly value: Expression }
);
/** What a call to a function outside the lane needs to know about it. */
export interface Outside {
  readonly name: string;
  readonly params: number;
  /** Parameters that travel as doubles in d0.., in order. */
  readonly reals: readonly number[];
  readonly returnsReal: boolean;
}
export type ExpressionOf<K extends Expression["kind"]> = Extract<Expression, { kind: K }>;

export type Statement =
  | { readonly kind: "set"; readonly variable: Variable; readonly value: Expression }
  | { readonly kind: "setModule"; readonly module: ModuleVariable; readonly value: Expression }
  | { readonly kind: "store"; readonly cell: MemoryCell; readonly base: Expression; readonly offset: Expression; readonly value: Expression }
  /** Copies or fills a range of memory: the arguments of the C function of that name. */
  | { readonly kind: "range"; readonly callee: "memcpy" | "memset"; readonly args: readonly Expression[] }
  | { readonly kind: "evaluate"; readonly value: Expression }
  /** A call whose callee returns nothing. */
  | { readonly kind: "run"; readonly callee: string; readonly args: readonly Expression[] }
  | { readonly kind: "if"; readonly condition: Expression; readonly then: readonly Statement[]; readonly otherwise: readonly Statement[] }
  | {
    readonly kind: "loop";
    readonly before: Expression | null;
    readonly body: readonly Statement[];
    readonly update: readonly Statement[];
    readonly after: Expression | null;
    readonly exit: Target;
    readonly next: Target;
  }
  | { readonly kind: "jump"; readonly target: Target }
  | { readonly kind: "return"; readonly value: Expression | null }
  | { readonly kind: "block"; readonly body: readonly Statement[]; readonly exit: Target | null };
export type StatementOf<K extends Statement["kind"]> = Extract<Statement, { kind: K }>;

export interface NumericFunction {
  readonly name: string;
  readonly params: readonly Variable[];
  readonly result: ValueType | null;
  body: readonly Statement[];
  /** Join of the returned values; null while no return was reached. */
  resultRange: Range | null;
  resultSignedZero: boolean;
  /** Its end (or a return) was reached. */
  completes: boolean;
  /** Code outside the lane calls it (or takes its address): it needs the boundary and the general version. */
  external: boolean;
}

let nextId = 1;
export function newVariable(name: string, type: ValueType): Variable {
  return { id: nextId++, name, type, range: null, writes: 0, source: null, signedZero: false, integral: false };
}
export function newTarget(): Target { return { id: nextId++ }; }

export function numberOf(value: number): Expression { return { kind: "number", type: "number", value, range: null }; }
export function read(variable: Variable): Expression { return { kind: "variable", type: variable.type, variable, range: null }; }

export function children(e: Expression): readonly Expression[] {
  switch (e.kind) {
    case "number": case "boolean": case "variable": case "module": case "special": case "text": return [];
    case "arithmetic": case "bits": case "compare": case "logic": return [e.left, e.right];
    case "negate": case "not": case "toValue": return [e.value];
    case "choose": return [e.condition, e.then, e.otherwise];
    case "load": return [e.base, e.offset];
    case "textLength": return [e.text];
    case "textByte": return [e.text, e.index];
    case "arrayLength": return [e.array];
    case "element": return [e.array, e.index];
    case "math": case "call": case "outside": return e.args;
    case "block": return [e.value];
  }
}

export interface Visitor {
  readonly expression?: (e: Expression) => void;
  readonly statement?: (s: Statement) => void;
}
export function visitExpression(e: Expression, visitor: Visitor): void {
  visitor.expression?.(e);
  if (e.kind === "block") visitStatements(e.body, visitor);
  for (const child of children(e)) visitExpression(child, visitor);
}
export function visitStatements(list: readonly Statement[], visitor: Visitor): void {
  for (const s of list) {
    visitor.statement?.(s);
    switch (s.kind) {
      case "set": case "setModule": case "evaluate": visitExpression(s.value, visitor); break;
      case "store": visitExpression(s.base, visitor); visitExpression(s.offset, visitor); visitExpression(s.value, visitor); break;
      case "run": case "range": for (const arg of s.args) visitExpression(arg, visitor); break;
      case "if": visitExpression(s.condition, visitor); visitStatements(s.then, visitor); visitStatements(s.otherwise, visitor); break;
      case "loop":
        if (s.before) visitExpression(s.before, visitor);
        visitStatements(s.body, visitor); visitStatements(s.update, visitor);
        if (s.after) visitExpression(s.after, visitor);
        break;
      case "return": if (s.value) visitExpression(s.value, visitor); break;
      case "block": visitStatements(s.body, visitor); break;
      case "jump": break;
    }
  }
}

export function sizeOf(fn: NumericFunction): number {
  let size = 0;
  visitStatements(fn.body, { expression: () => { size += 1; }, statement: () => { size += 1; } });
  return size;
}
export function calleesOf(list: readonly Statement[]): Set<string> {
  const out = new Set<string>();
  visitStatements(list, {
    expression: (e) => { if (e.kind === "call") out.add(e.callee); },
    statement: (s) => { if (s.kind === "run") out.add(s.callee); },
  });
  return out;
}
/** Whether evaluating it can write a variable. */
export function writesVariables(e: Expression): boolean {
  let found = false;
  visitExpression(e, { statement: (s) => { if (s.kind === "set") found = true; } });
  return found;
}

/** Recounts the writes of every variable of a finished body. */
export function linkVariables(fn: NumericFunction): void {
  const seen = new Set<Variable>(fn.params);
  visitStatements(fn.body, {
    expression: (e) => { if (e.kind === "variable") seen.add(e.variable); },
    statement: (s) => { if (s.kind === "set") seen.add(s.variable); },
  });
  for (const v of seen) { v.writes = 0; v.source = null; v.range = null; v.signedZero = false; v.integral = false; }
  for (const p of fn.params) p.writes = 1;
  visitStatements(fn.body, {
    statement: (s) => {
      if (s.kind !== "set") return;
      s.variable.writes += 1;
      s.variable.source = s.variable.writes === 1 ? s.value : null;
    },
  });
}

/** Copies a body with fresh variables and targets; `bound` replaces reads of some variables. */
class Copier {
  private readonly variables = new Map<Variable, Variable>();
  private readonly targets = new Map<Target, Target>();
  constructor(private readonly bound: ReadonlyMap<Variable, Expression>, private readonly onReturn: ((value: Expression | null) => Statement[]) | null) {}

  variable(v: Variable): Variable {
    const known = this.variables.get(v);
    if (known) return known;
    const fresh = newVariable(v.name, v.type);
    this.variables.set(v, fresh);
    return fresh;
  }
  private target(t: Target): Target {
    const known = this.targets.get(t);
    if (known) return known;
    const fresh = newTarget();
    this.targets.set(t, fresh);
    return fresh;
  }
  expression(e: Expression): Expression {
    switch (e.kind) {
      case "number": case "boolean": case "module": case "special": case "text": return { ...e, range: null };
      case "variable": {
        const bound = this.bound.get(e.variable);
        return bound ? { ...bound, range: null } : read(this.variable(e.variable));
      }
      case "arithmetic": case "bits": case "compare": case "logic": return { ...e, range: null, left: this.expression(e.left), right: this.expression(e.right) };
      case "negate": case "not": case "toValue": return { ...e, range: null, value: this.expression(e.value) };
      case "choose": return { ...e, range: null, condition: this.expression(e.condition), then: this.expression(e.then), otherwise: this.expression(e.otherwise) };
      case "load": return { ...e, range: null, base: this.expression(e.base), offset: this.expression(e.offset) };
      case "textLength": return { ...e, range: null, text: this.expression(e.text) };
      case "textByte": return { ...e, range: null, text: this.expression(e.text), index: this.expression(e.index) };
      case "arrayLength": return { ...e, range: null, array: this.expression(e.array) };
      case "element": return { ...e, range: null, array: this.expression(e.array), index: this.expression(e.index) };
      case "math": case "call": case "outside": return { ...e, range: null, args: e.args.map((arg) => this.expression(arg)) };
      case "block": return { ...e, range: null, body: this.statements(e.body), exit: e.exit && this.target(e.exit), value: this.expression(e.value) };
    }
  }
  statements(list: readonly Statement[]): Statement[] {
    return list.flatMap((s): Statement[] => {
      switch (s.kind) {
        case "set": return [{ ...s, variable: this.variable(s.variable), value: this.expression(s.value) }];
        case "setModule": case "evaluate": return [{ ...s, value: this.expression(s.value) }];
        case "store": return [{ ...s, base: this.expression(s.base), offset: this.expression(s.offset), value: this.expression(s.value) }];
        case "run": case "range": return [{ ...s, args: s.args.map((arg) => this.expression(arg)) }];
        case "if": return [{ ...s, condition: this.expression(s.condition), then: this.statements(s.then), otherwise: this.statements(s.otherwise) }];
        case "loop": return [{
          ...s, before: s.before && this.expression(s.before), body: this.statements(s.body), update: this.statements(s.update),
          after: s.after && this.expression(s.after), exit: this.target(s.exit), next: this.target(s.next),
        }];
        case "jump": return [{ ...s, target: this.target(s.target) }];
        case "return": {
          const value = s.value && this.expression(s.value);
          return this.onReturn ? this.onReturn(value) : [{ ...s, value }];
        }
        case "block": return [{ ...s, body: this.statements(s.body), exit: s.exit && this.target(s.exit) }];
      }
    });
  }
}

const SMALL_BODY = 60;
const SINGLE_CALL_BODY = 500;
const GROWN_BODY = 3000;

function countReturns(list: readonly Statement[]): number {
  let count = 0;
  visitStatements(list, { statement: (s) => { if (s.kind === "return") count += 1; } });
  return count;
}

/** The body of `callee` as statements that end with its value in `value` (null when it returns nothing). */
function inlineBody(callee: NumericFunction, args: readonly Expression[]): { body: Statement[]; exit: Target | null; value: Expression | null } {
  const written = new Set<Variable>();
  visitStatements(callee.body, { statement: (s) => { if (s.kind === "set") written.add(s.variable); } });
  const bound = new Map<Variable, Expression>(), body: Statement[] = [], simple = !args.some(writesVariables);
  callee.params.forEach((param, i) => {
    const arg = args[i]!;
    if (simple && !written.has(param) && (arg.kind === "number" || arg.kind === "boolean" || arg.kind === "variable")) bound.set(param, arg);
  });
  const last = callee.body[callee.body.length - 1], returns = countReturns(callee.body);
  const straight = returns === 0 || (returns === 1 && last !== undefined && last.kind === "return");
  const exit = straight ? null : newTarget(), result = straight || callee.result === null ? null : newVariable(`${callee.name}$`, callee.result);
  const copier = new Copier(bound, straight ? null : (value) => {
    const out: Statement[] = result && value ? [{ kind: "set", variable: result, value }] : [];
    if (exit) out.push({ kind: "jump", target: exit });
    return out;
  });
  callee.params.forEach((param, i) => { if (!bound.has(param)) body.push({ kind: "set", variable: copier.variable(param), value: args[i]! }); });
  if (!straight) {
    body.push(...copier.statements(callee.body));
    return { body, exit, value: result && read(result) };
  }
  const tail = last !== undefined && last.kind === "return" ? last : null;
  body.push(...copier.statements(tail ? callee.body.slice(0, -1) : callee.body));
  return { body, exit: null, value: tail?.value ? copier.expression(tail.value) : null };
}

/** Puts the bodies of small leaf functions (and of functions called once) in place of their calls. */
export function inlineCalls(functions: ReadonlyMap<string, NumericFunction>): void {
  const done = new Set<string>(), open = new Set<string>(), sites = new Map<string, number>();
  for (const fn of functions.values()) {
    visitStatements(fn.body, {
      expression: (e) => { if (e.kind === "call") sites.set(e.callee, (sites.get(e.callee) ?? 0) + 1); },
      statement: (s) => { if (s.kind === "run") sites.set(s.callee, (sites.get(s.callee) ?? 0) + 1); },
    });
  }
  const process = (fn: NumericFunction): void => {
    if (done.has(fn.name) || open.has(fn.name)) return;
    open.add(fn.name);
    for (const name of calleesOf(fn.body)) process(functions.get(name)!);
    let size = sizeOf(fn);
    const accepts = (name: string): NumericFunction | null => {
      const callee = functions.get(name)!;
      if (!done.has(name) || calleesOf(callee.body).size > 0 || size > GROWN_BODY) return null;
      const cost = sizeOf(callee), once = sites.get(name) === 1 && !callee.external;
      if (cost > (once ? SINGLE_CALL_BODY : SMALL_BODY)) return null;
      size += cost;
      return callee;
    };
    const inExpression = (e: Expression): Expression => {
      switch (e.kind) {
        case "number": case "boolean": case "variable": case "module": case "special": case "text": return e;
        case "arithmetic": case "bits": case "compare": case "logic": return { ...e, left: inExpression(e.left), right: inExpression(e.right) };
        case "negate": case "not": case "toValue": return { ...e, value: inExpression(e.value) };
        case "choose": return { ...e, condition: inExpression(e.condition), then: inExpression(e.then), otherwise: inExpression(e.otherwise) };
        case "load": return { ...e, base: inExpression(e.base), offset: inExpression(e.offset) };
        case "textLength": return { ...e, text: inExpression(e.text) };
        case "textByte": return { ...e, text: inExpression(e.text), index: inExpression(e.index) };
        case "arrayLength": return { ...e, array: inExpression(e.array) };
        case "element": return { ...e, array: inExpression(e.array), index: inExpression(e.index) };
        case "math": case "outside": return { ...e, args: e.args.map(inExpression) };
        case "block": return { ...e, body: inStatements(e.body), value: inExpression(e.value) };
        case "call": {
          const args = e.args.map(inExpression), callee = accepts(e.callee);
          if (!callee) return { ...e, args };
          const { body, exit, value } = inlineBody(callee, args);
          return value === null ? { ...e, args } : { kind: "block", type: e.type, range: null, body, exit, value };
        }
      }
    };
    const inStatements = (list: readonly Statement[]): Statement[] => list.map((s): Statement => {
      switch (s.kind) {
        case "set": case "setModule": case "evaluate": return { ...s, value: inExpression(s.value) };
        case "store": return { ...s, base: inExpression(s.base), offset: inExpression(s.offset), value: inExpression(s.value) };
        case "if": return { ...s, condition: inExpression(s.condition), then: inStatements(s.then), otherwise: inStatements(s.otherwise) };
        case "loop": return { ...s, before: s.before && inExpression(s.before), body: inStatements(s.body), update: inStatements(s.update), after: s.after && inExpression(s.after) };
        case "return": return { ...s, value: s.value && inExpression(s.value) };
        case "block": return { ...s, body: inStatements(s.body) };
        case "jump": return s;
        case "range": return { ...s, args: s.args.map(inExpression) };
        case "run": {
          const args = s.args.map(inExpression), callee = accepts(s.callee);
          if (!callee) return { ...s, args };
          const { body, exit, value } = inlineBody(callee, args);
          return { kind: "block", body: value === null ? body : [...body, { kind: "evaluate", value }], exit };
        }
      }
    });
    fn.body = inStatements(fn.body);
    open.delete(fn.name);
    done.add(fn.name);
  };
  for (const fn of functions.values()) process(fn);
}

/** The value before the analysis reaches it. */
export function rangeOf(e: Expression): Range { return e.range ?? TOP; }
