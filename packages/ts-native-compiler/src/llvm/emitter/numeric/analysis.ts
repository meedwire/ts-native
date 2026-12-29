/**
 * Proves which numbers are exact integers: an abstract interpretation of the tree with intervals, sensitive to
 * conditions, over all the functions of the lane together.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Only annotates the tree (ranges, signed zeros, checks not needed); knows neither registers nor assembly.
 */
import {
  accessed, arithmetic, bits, compared, EXACT, equal, exactly, integers, isExactInteger, isZero, join, LENGTH, mathOf, negate, TOP, widen, within, WORD,
  type Range,
} from "./range.ts";
import {
  rangeOf, visitStatements, type Expression, type ExpressionOf, type NumericFunction, type Statement, type StatementOf, type Target, type Variable,
} from "./tree.ts";

const TRUTH: Range = integers(0, 1);
/**
 * A word read from memory is an address or a count. An address with a tag in its top byte does not fit, but the general
 * version also computes on such a word as an integer, and both keep its low 61 bits.
 */
const WORD_READ: Range = integers(-(2 ** 52), 2 ** 52);
/**
 * How many times one activation of a loop can add to a variable. At one addition per cycle and 5 GHz this takes
 * 7 hours; a loop that adds less than 64 per turn stays an exact integer under it.
 */
const TURNS = 2 ** 47;
const PLAIN_TURNS = 3, PLAIN_ROUNDS = 5;

class State {
  constructor(public ranges: Map<Variable, Range>, public facts: Set<string>, public dead: boolean) {}
  static empty(): State { return new State(new Map(), new Set(), false); }
  clone(): State { return new State(new Map(this.ranges), new Set(this.facts), this.dead); }
  assign(other: State): void { this.ranges = other.ranges; this.facts = other.facts; this.dead = other.dead; }
  /** Becomes the join of both. */
  merge(other: State | null): void {
    if (other === null || other.dead) return;
    if (this.dead) { this.assign(other.clone()); return; }
    for (const [variable, range] of other.ranges) this.ranges.set(variable, join(this.ranges.get(variable) ?? null, range));
    for (const fact of this.facts) if (!other.facts.has(fact)) this.facts.delete(fact);
  }
  same(other: State): boolean {
    if (this.dead !== other.dead || this.facts.size !== other.facts.size || this.ranges.size !== other.ranges.size) return false;
    for (const [variable, range] of this.ranges) { const r = other.ranges.get(variable); if (!r || !equal(r, range)) return false; }
    for (const fact of this.facts) if (!other.facts.has(fact)) return false;
    return true;
  }
  forget(variable: Variable): void {
    this.facts.delete(verified(variable));
    for (const fact of this.facts) if (fact.startsWith(`${variable.id}<`) || fact.endsWith(`<${variable.id}`)) this.facts.delete(fact);
  }
}
function verified(text: Variable): string { return `text ${text.id}`; }
function insideText(index: Variable, text: Variable): string { return `${index.id}<${text.id}`; }

/** `v = v + e`, `v = e + v` or `v = v - e`: what is added, and with which sign. */
function increment(s: StatementOf<"set">): { readonly by: Expression; readonly sign: 1 | -1 } | null {
  const e = s.value, self = (x: Expression): boolean => x.kind === "variable" && x.variable === s.variable;
  if (e.kind !== "arithmetic") return null;
  if (e.op === "add") return self(e.left) ? { by: e.right, sign: 1 } : self(e.right) ? { by: e.left, sign: 1 } : null;
  return e.op === "sub" && self(e.left) ? { by: e.right, sign: -1 } : null;
}

/** A variable that a loop only adds to: where it started and the least and most added at once. */
interface Accumulator { readonly start: Range; lo: number; hi: number }
function held(range: Range, sum: Accumulator): Range {
  // Outside the exact integers each addition also rounds, by no more than what it adds.
  const reach = (start: number, step: number): number => {
    const end = start + step * TURNS;
    return range.integral && Math.abs(end) <= EXACT ? end : end + step * TURNS;
  };
  return within(range, reach(sum.start.lo, sum.lo), reach(sum.start.hi, sum.hi)) ?? range;
}

/** The variable whose length `e` is, when `e` is the length of a text that never changes. */
function lengthOf(e: Expression): Variable | null {
  if (e.kind === "textLength" && e.text.kind === "variable" && e.text.variable.writes === 1) return e.text.variable;
  return e.kind === "variable" && e.variable.source !== null && e.variable.source.kind !== "variable" ? lengthOf(e.variable.source) : null;
}

class Analysis {
  private recording = false;
  private changed = false;
  private round = 0;
  private current: NumericFunction | null = null;
  private readonly landings = new Map<Target, State>();
  private readonly accumulators = new Map<Variable, Accumulator>();
  private readonly incoming = new Map<Variable, Range>();
  private readonly unverified = new Set<Variable>();
  /** What each expression gave the last time it was evaluated. */
  private readonly latest = new Map<Expression, Range>();
  private readonly assigned = new Map<Statement, ReadonlyMap<Variable, boolean>>();

  constructor(private readonly functions: ReadonlyMap<string, NumericFunction>) {}

  run(): void {
    for (const fn of this.functions.values()) {
      fn.resultRange = null;
      fn.completes = false;
      if (!fn.external) continue;
      for (const p of fn.params) this.incoming.set(p, p.type === "number" ? (p.integral ? WORD : TOP) : TRUTH);
    }
    do {
      this.changed = false;
      this.round += 1;
      for (const fn of this.functions.values()) this.function(fn);
    } while (this.changed);
    this.recording = true;
    for (const fn of this.functions.values()) this.function(fn);
  }

  private function(fn: NumericFunction): void {
    const state = State.empty();
    for (const p of fn.params) {
      const range = this.incoming.get(p);
      if (!range) return;
      state.ranges.set(p, range);
      if (p.type === "string" && !this.unverified.has(p)) state.facts.add(verified(p));
      if (this.recording) p.range = join(p.range, range);
    }
    this.current = fn;
    this.statements(fn.body, state);
    if (!state.dead && !fn.completes) { fn.completes = true; this.changed = true; }
  }

  private grow(known: Range | null, next: Range): Range {
    const joined = join(known, next);
    if (known !== null && equal(joined, known)) return known;
    this.changed = true;
    return known !== null && this.round > PLAIN_ROUNDS ? widen(known, joined) : joined;
  }

  private pass(callee: string, args: readonly Expression[], state: State): NumericFunction {
    const fn = this.functions.get(callee)!, ranges = args.map((arg) => this.expression(arg, state));
    if (state.dead) return fn;
    fn.params.forEach((p, i) => {
      if (p.type === "string" && !this.isVerified(args[i]!, state) && !this.unverified.has(p)) { this.unverified.add(p); this.changed = true; }
      this.incoming.set(p, this.grow(this.incoming.get(p) ?? null, ranges[i]!));
    });
    if (!fn.completes) state.dead = true;
    return fn;
  }

  private isVerified(text: Expression, state: State): boolean {
    return text.kind === "text" || (text.kind === "module" && text.module.constant) || (text.kind === "variable" && state.facts.has(verified(text.variable)));
  }
  /** Using a value as a text throws unless it is one. */
  private useText(text: Expression, state: State): boolean {
    const known = this.isVerified(text, state);
    if (text.kind === "variable") state.facts.add(verified(text.variable));
    return known;
  }

  expression(e: Expression, state: State): Range {
    const range = this.valueOf(e, state);
    this.latest.set(e, range);
    if (this.recording && !state.dead) e.range = join(e.range, range);
    return range;
  }

  private valueOf(e: Expression, state: State): Range {
    switch (e.kind) {
      case "number": return exactly(e.value);
      case "boolean": return exactly(e.value ? 1 : 0);
      case "variable": return state.ranges.get(e.variable) ?? TOP;
      case "module": return e.module.mode === "raw" ? WORD : e.type === "number" ? TOP : TRUTH;
      case "special": case "text": return TRUTH;
      case "toValue": this.expression(e.value, state); return TRUTH;
      case "outside": for (const arg of e.args) this.expression(arg, state); return e.type === "number" ? TOP : TRUTH;
      case "arithmetic": { const left = this.expression(e.left, state); return arithmetic(e.op, left, this.expression(e.right, state)); }
      case "bits": { const left = this.expression(e.left, state); return bits(e.op, left, this.expression(e.right, state)); }
      case "negate": return negate(this.expression(e.value, state));
      case "compare": case "logic": case "not": {
        const [yes, no] = this.condition(e, state.clone()), never = no.dead, always = yes.dead;
        yes.merge(no);
        state.assign(yes);
        return never ? exactly(1) : always ? exactly(0) : TRUTH;
      }
      case "choose": {
        const [yes, no] = this.condition(e.condition, state.clone());
        const a = yes.dead ? null : this.expression(e.then, yes), b = no.dead ? null : this.expression(e.otherwise, no);
        const from = [yes.dead ? null : a, no.dead ? null : b];
        yes.merge(no);
        state.assign(yes);
        return from.reduce<Range | null>((sum, r) => (r ? join(sum, r) : sum), null) ?? TOP;
      }
      case "load": {
        this.expression(e.base, state); this.expression(e.offset, state);
        this.touch(e.base, e.offset, state);
        if (e.cell.float) return TOP;
        const width = e.cell.bytes * 8;
        return width === 64 ? WORD_READ : e.cell.signed ? integers(-(2 ** (width - 1)), 2 ** (width - 1) - 1) : integers(0, 2 ** width - 1);
      }
      case "textLength": {
        this.expression(e.text, state);
        const known = this.useText(e.text, state);
        if (this.recording && !state.dead) e.verified = e.verified && known;
        return LENGTH;
      }
      case "textByte": {
        this.expression(e.text, state);
        const index = this.expression(e.index, state), known = this.useText(e.text, state);
        const inside = index.lo >= 0 && isExactInteger(index, false) && e.index.kind === "variable" && e.text.kind === "variable" &&
          state.facts.has(insideText(e.index.variable, e.text.variable));
        if (this.recording && !state.dead) { e.verified = e.verified && known; e.inside = e.inside && inside; }
        return inside ? integers(0, 255) : { ...integers(0, 255), nan: true };
      }
      case "arrayLength": this.expression(e.array, state); return LENGTH;
      case "element": this.expression(e.array, state); this.expression(e.index, state); return TRUTH;
      case "math": return mathOf(e.op, e.args.map((arg) => this.expression(arg, state)));
      case "call": {
        const fn = this.pass(e.callee, e.args, state);
        if (fn.result === "number" && fn.resultRange === null) state.dead = true;
        return fn.resultRange ?? TRUTH;
      }
      case "block": this.block(e.body, e.exit, state); return this.expression(e.value, state);
    }
  }

  private touch(base: Expression, offset: Expression, state: State): void {
    if (base.kind !== "variable" || offset.kind !== "number") return;
    const range = state.ranges.get(base.variable);
    if (range) state.ranges.set(base.variable, accessed(range, offset.value));
  }

  /** The states in which it holds and in which it does not. Consumes `state`. */
  private condition(e: Expression, state: State): readonly [State, State] {
    if (state.dead) return [state, state.clone()];
    switch (e.kind) {
      case "logic": {
        const [yes, no] = this.condition(e.left, state);
        const [first, second] = e.op === "and" ? this.condition(e.right, yes) : this.condition(e.right, no);
        if (e.op === "and") { second.merge(no); return this.decided(e, first, second); }
        first.merge(yes);
        return this.decided(e, first, second);
      }
      case "not": { const [yes, no] = this.condition(e.value, state); return this.decided(e, no, yes); }
      case "compare": {
        const a = this.expression(e.left, state), b = this.expression(e.right, state);
        if (e.left.type !== "number") return this.decided(e, state, state.clone());
        const side = (holds: boolean): State => {
          const out = state.clone(), narrowed = compared(e.op, holds, a, b);
          if (!narrowed) { out.dead = true; return out; }
          if (e.left.kind === "variable") out.ranges.set(e.left.variable, narrowed[0]);
          if (e.right.kind === "variable") out.ranges.set(e.right.variable, narrowed[1]);
          return out;
        };
        const yes = side(true), no = side(false);
        const less = e.op === "lt" ? [e.left, e.right] as const : e.op === "gt" ? [e.right, e.left] as const : null;
        const text = less && lengthOf(less[1]);
        if (less && text && less[0].kind === "variable") yes.facts.add(insideText(less[0].variable, text));
        return this.decided(e, yes, no);
      }
      case "boolean": { const other = state.clone(); (e.value ? other : state).dead = true; return this.decided(e, state, other); }
      default: this.expression(e, state); return [state, state.clone()];
    }
  }
  private decided(e: Expression, yes: State, no: State): readonly [State, State] {
    if (this.recording) {
      if (!yes.dead) e.range = join(e.range, exactly(1));
      if (!no.dead) e.range = join(e.range, exactly(0));
    }
    return [yes, no];
  }

  private land(target: Target, state: State): void {
    if (state.dead) return;
    const known = this.landings.get(target);
    if (known) known.merge(state); else this.landings.set(target, state.clone());
  }
  private arrive(target: Target, state: State): void {
    state.merge(this.landings.get(target) ?? null);
    this.landings.delete(target);
  }

  private block(body: readonly Statement[], exit: Target | null, state: State): void {
    this.statements(body, state);
    if (exit) this.arrive(exit, state);
  }

  private statements(list: readonly Statement[], state: State): void {
    for (const s of list) {
      if (state.dead) return;
      this.statement(s, state);
    }
  }

  private statement(s: Statement, state: State): void {
    switch (s.kind) {
      case "set": {
        const range = this.expression(s.value, state);
        if (state.dead) return;
        const known = this.isVerified(s.value, state), held = this.accumulate(s, range);
        state.forget(s.variable);
        if (s.variable.type === "string" && known) state.facts.add(verified(s.variable));
        state.ranges.set(s.variable, held);
        if (this.recording) s.variable.range = join(s.variable.range, held);
        return;
      }
      case "setModule": case "evaluate": this.expression(s.value, state); return;
      case "store":
        this.expression(s.base, state); this.expression(s.offset, state); this.expression(s.value, state);
        this.touch(s.base, s.offset, state);
        return;
      case "range": for (const arg of s.args) this.expression(arg, state); return;
      case "run": this.pass(s.callee, s.args, state); return;
      case "if": {
        const [yes, no] = this.condition(s.condition, state.clone());
        this.statements(s.then, yes); this.statements(s.otherwise, no);
        if (yes.dead) state.assign(no); else { yes.merge(no); state.assign(yes); }
        return;
      }
      case "loop": this.loop(s, state); return;
      case "jump": this.land(s.target, state); state.dead = true; return;
      case "return": {
        const fn = this.current!, range = s.value && this.expression(s.value, state);
        if (state.dead) return;
        if (range) fn.resultRange = this.grow(fn.resultRange, range);
        if (!fn.completes) { fn.completes = true; this.changed = true; }
        state.dead = true;
        return;
      }
      case "block": this.block(s.body, s.exit, state); return;
    }
  }

  /** Holds a variable that a running loop only adds to within `start + TURNS * step`. */
  private accumulate(s: StatementOf<"set">, range: Range): Range {
    const sum = this.accumulators.get(s.variable), step = sum && increment(s);
    if (!sum || !step) return range;
    const by = this.latest.get(step.by)!, lo = step.sign > 0 ? by.lo : -by.hi, hi = step.sign > 0 ? by.hi : -by.lo;
    if (lo < sum.lo || hi > sum.hi) { sum.lo = Math.min(sum.lo, lo); sum.hi = Math.max(sum.hi, hi); }
    return held(range, sum);
  }
  /** The variables a loop writes, and whether it only adds to them. */
  private writesOf(s: StatementOf<"loop">): ReadonlyMap<Variable, boolean> {
    const known = this.assigned.get(s);
    if (known) return known;
    const out = new Map<Variable, boolean>();
    visitStatements([s], {
      statement: (inner) => { if (inner.kind === "set") out.set(inner.variable, (out.get(inner.variable) ?? inner.variable.type === "number") && increment(inner) !== null); },
    });
    this.assigned.set(s, out);
    return out;
  }

  private loop(s: StatementOf<"loop">, state: State): void {
    const recording = this.recording, entry = state.clone(), mine: Variable[] = [];
    for (const [variable, adds] of this.writesOf(s)) {
      const start = entry.ranges.get(variable);
      if (!adds || !start || this.accumulators.has(variable) || !Number.isFinite(start.lo) || !Number.isFinite(start.hi)) continue;
      this.accumulators.set(variable, { start, lo: 0, hi: 0 });
      mine.push(variable);
    }
    const turn = (header: State): { readonly again: State; readonly leave: State } => {
      this.landings.delete(s.exit); this.landings.delete(s.next);
      let inside = header.clone(), leave = new State(new Map(), new Set(), true);
      if (s.before) { const [yes, no] = this.condition(s.before, inside); inside = yes; leave = no; }
      this.statements(s.body, inside);
      this.arrive(s.next, inside);
      this.statements(s.update, inside);
      if (s.after && !inside.dead) { const [yes, no] = this.condition(s.after, inside); inside = yes; if (leave.dead) leave = no; else leave.merge(no); }
      this.arrive(s.exit, leave);
      const again = entry.clone();
      again.merge(inside);
      return { again, leave };
    };
    this.recording = false;
    let header = entry.clone(), count = 0;
    for (;;) {
      const known = [...this.accumulators.values()].map(({ lo, hi }) => ({ lo, hi })), { again } = turn(header);
      again.merge(header);
      // The bound holds at every turn, so growth past it is not growth.
      for (const [variable, sum] of this.accumulators) {
        const range = again.ranges.get(variable);
        if (range) again.ranges.set(variable, held(range, sum));
      }
      // `merge` keeps the ranges of variables declared inside the loop; they are written before they are read.
      if (again.same(header) && [...this.accumulators.values()].every((sum, i) => sum.lo === known[i]!.lo && sum.hi === known[i]!.hi)) break;
      count += 1;
      if (count > PLAIN_TURNS) for (const [variable, range] of again.ranges) {
        const before = header.ranges.get(variable);
        if (!before || equal(before, range)) continue;
        const sum = this.accumulators.get(variable);
        const wide = widen(before, range);
        again.ranges.set(variable, sum ? held(wide, sum) : wide);
      }
      header = again;
    }
    for (let i = 0; i < 2; i++) header = turn(header).again;
    this.recording = recording;
    state.assign(turn(header).leave);
    for (const variable of mine) this.accumulators.delete(variable);
  }
}

/** Whether the sign of a zero in each operand reaches the result, when the sign of the result is noticed or not. */
export function operandZeros(e: ExpressionOf<"arithmetic">, seen: boolean): readonly [boolean, boolean] {
  const a = rangeOf(e.left), b = rangeOf(e.right);
  switch (e.op) {
    case "add": return [seen && b.negativeZero, seen && a.negativeZero];
    case "sub": return [seen && isZero(b), seen && a.negativeZero];
    case "mul": return [seen, seen];
    case "div": return [seen, true];
    case "mod": return [seen, false];
  }
}
/** Operands whose result is thrown away outside the low 32 bits make a division by zero harmless: both signs give 0. */
export function isWholeDivision(e: Expression): e is ExpressionOf<"arithmetic"> { return e.kind === "arithmetic" && e.op === "div"; }

/** Marks the variables and results in which a -0 would be noticed. */
class SignedZeros {
  private changed = false;
  constructor(private readonly functions: ReadonlyMap<string, NumericFunction>) {}
  run(): void {
    for (const fn of this.functions.values()) fn.resultSignedZero = fn.external;
    do {
      this.changed = false;
      for (const fn of this.functions.values()) this.statements(fn.body, fn);
    } while (this.changed);
  }
  private statements(list: readonly Statement[], fn: NumericFunction): void {
    for (const s of list) {
      switch (s.kind) {
        case "set": this.expression(s.value, s.variable.signedZero, fn); break;
        case "setModule": this.expression(s.value, true, fn); break;
        case "evaluate": this.expression(s.value, false, fn); break;
        case "store": this.expression(s.base, false, fn); this.expression(s.offset, false, fn); this.expression(s.value, s.cell.float, fn); break;
        case "range": for (const arg of s.args) this.expression(arg, false, fn); break;
        case "run": this.args(s.callee, s.args, fn); break;
        case "if": this.expression(s.condition, false, fn); this.statements(s.then, fn); this.statements(s.otherwise, fn); break;
        case "loop":
          if (s.before) this.expression(s.before, false, fn);
          this.statements(s.body, fn); this.statements(s.update, fn);
          if (s.after) this.expression(s.after, false, fn);
          break;
        case "return": if (s.value) this.expression(s.value, fn.resultSignedZero, fn); break;
        case "block": this.statements(s.body, fn); break;
        case "jump": break;
      }
    }
  }
  private args(callee: string, args: readonly Expression[], fn: NumericFunction): void {
    const { params } = this.functions.get(callee)!;
    args.forEach((arg, i) => this.expression(arg, params[i]!.signedZero, fn));
  }
  private expression(e: Expression, seen: boolean, fn: NumericFunction): void {
    const go = (x: Expression, noticed: boolean): void => this.expression(x, noticed, fn);
    switch (e.kind) {
      case "variable":
        if (seen && !e.variable.signedZero) { e.variable.signedZero = true; this.changed = true; }
        return;
      case "arithmetic": { const [left, right] = operandZeros(e, seen); go(e.left, left); go(e.right, right); return; }
      case "bits":
        for (const x of [e.left, e.right]) if (isWholeDivision(x)) { go(x.left, false); go(x.right, false); } else go(x, false);
        return;
      case "negate": go(e.value, seen); return;
      case "compare": case "logic": go(e.left, false); go(e.right, false); return;
      case "not": go(e.value, false); return;
      case "choose": go(e.condition, false); go(e.then, seen); go(e.otherwise, seen); return;
      case "load": go(e.base, false); go(e.offset, false); return;
      case "textByte": go(e.index, false); return;
      case "element": go(e.index, false); return;
      case "math": for (const arg of e.args) go(arg, seen && e.op !== "abs"); return;
      case "call": {
        const callee = this.functions.get(e.callee)!;
        if (seen && !callee.resultSignedZero) { callee.resultSignedZero = true; this.changed = true; }
        this.args(e.callee, e.args, fn);
        return;
      }
      case "outside": for (const arg of e.args) go(arg, true); return;
      case "toValue": go(e.value, true); return;
      case "block": this.statements(e.body, fn); go(e.value, seen); return;
      case "number": case "boolean": case "module": case "special": case "text": case "textLength": case "arrayLength": return;
    }
  }
}

/** Marks the variables that feed addresses, indexes, masks and integer cells: the boundary expects integers in them. */
function markIntegrals(functions: ReadonlyMap<string, NumericFunction>): void {
  const values = new Map<Variable, Expression[]>(), returned = new Map<string, Expression[]>();
  for (const fn of functions.values()) {
    const list: Expression[] = [];
    returned.set(fn.name, list);
    visitStatements(fn.body, {
      statement: (s) => {
        if (s.kind === "return" && s.value) list.push(s.value);
        if (s.kind === "set") values.set(s.variable, [...(values.get(s.variable) ?? []), s.value]);
      },
    });
  }
  let changed = false;
  const whole = (e: Expression): boolean => e.kind === "number" && Number.isInteger(e.value);
  const mark = (e: Expression): void => {
    switch (e.kind) {
      case "variable":
        if (e.variable.integral || e.variable.type !== "number") return;
        e.variable.integral = true;
        changed = true;
        for (const value of values.get(e.variable) ?? []) mark(value);
        return;
      case "arithmetic": if (e.op !== "div") { mark(e.left); mark(e.right); } return;
      case "negate": mark(e.value); return;
      case "choose": mark(e.then); mark(e.otherwise); return;
      case "block": mark(e.value); return;
      default: return;
    }
  };
  const evident = (e: Expression): boolean => (e.kind === "variable" && e.variable.integral) || (e.kind === "load" && !e.cell.float) ||
    e.kind === "textLength" || e.kind === "arrayLength" || e.kind === "bits";
  const args = (callee: string, list: readonly Expression[]): void => { functions.get(callee)!.params.forEach((p, i) => { if (p.integral) mark(list[i]!); }); };
  for (const [variable, list] of values) {
    const counts = list.every((value) => whole(value) || (value.kind === "arithmetic" && (value.op === "add" || value.op === "sub") &&
      value.left.kind === "variable" && value.left.variable === variable && whole(value.right)));
    if (counts && list.length > 1) variable.integral = true;
  }
  do {
    changed = false;
    for (const fn of functions.values()) visitStatements(fn.body, {
      expression: (e) => {
        if (e.kind === "load") { mark(e.base); mark(e.offset); }
        else if (e.kind === "textByte" || e.kind === "element") mark(e.index);
        else if (e.kind === "bits" && !((e.op === "or" || e.op === "shr") && e.right.kind === "number" && e.right.value === 0)) { mark(e.left); mark(e.right); }
        else if (e.kind === "compare") { if (evident(e.left)) mark(e.right); if (evident(e.right)) mark(e.left); }
        else if (e.kind === "call") args(e.callee, e.args);
      },
      statement: (s) => {
        if (s.kind === "store") { mark(s.base); mark(s.offset); if (!s.cell.float) mark(s.value); }
        else if (s.kind === "range") for (const arg of s.args) mark(arg);
        else if (s.kind === "run") args(s.callee, s.args);
      },
    });
  } while (changed);
}

/** Annotates every function; returns those that index by something not proven an integer. */
export function analyze(functions: ReadonlyMap<string, NumericFunction>): ReadonlySet<string> {
  markIntegrals(functions);
  new Analysis(functions).run();
  new SignedZeros(functions).run();
  const refused = new Set<string>();
  for (const fn of functions.values()) visitStatements(fn.body, {
    expression: (e) => { if ((e.kind === "textByte" || e.kind === "element") && e.index.range !== null && !isExactInteger(e.index.range, false)) refused.add(fn.name); },
  });
  return refused;
}
