/**
 * Async/await lowering — stackless coroutines with JavaScript semantics.
 *
 * Every async function (top-level function, closure, method) becomes two
 * functions:
 *   1. a constructor with the original name and params: allocates the task (an
 *      AsyncFrame), saves params and `_env`, runs the body synchronously up to
 *      its first await and returns the task;
 *   2. a step function `__ntsc_async_<name>_step(frame, resume, isError)`.
 *
 * The body is flattened into numbered states joined by explicit jumps, so an
 * await may sit anywhere: inside try/catch/finally, loop conditions and updates,
 * switch, labeled loops and the middle of an expression. The step function
 * restores every function-level variable from the frame and runs
 *
 *   while (true) {
 *     try { <inject a rejected await>; __ntsc_async_dispatch: while (true) switch (state) { ... } }
 *     catch (e) { <route e to the state's catch/finally, or reject the task> }
 *   }
 *
 * A jump goes on inside the `try`: entering one saves the registers, and a loop with an await jumps some times for each turn.
 *
 * Each state's handler is fixed when the state is built (the try region it
 * lives in). A `finally` runs through a completion record (normal, return,
 * throw, jump) owned by its try statement. An await saves every variable to the
 * frame, subscribes the frame to the awaited value and returns; the scheduler
 * (`features/async/runtime/index.ts`) resumes it from the microtask queue,
 * never inline. Statements with no await, no return and no jump out of
 * themselves stay native.
 *
 * A generator is the same machine with another border (`Border`): its constructor does not run the body, a `yield` gives the value back to
 * who asked (`features/async/runtime/generator.ts`), and it may be resumed to return, which goes to the `finally` around the `yield`.
 */

import { operationNode } from "../ir/operation.ts";
import { writtenOrder } from "../ir/object-literal.ts";
import { mapChildren } from "../ir/map-children.ts";
import { sourcePlace } from "../ir/source-place.ts";
import type {
  IRFunctionDeclaration,
  IRIdentifier,
  IRNode,
  IRSwitchClause,
  TopLevelStmt,
  AssignOp,
  IRAwaitExpression,
  IRBinary,
} from "../ir/nodes.ts";
import { NATIVE_CALL_THIS_INTRINSIC, NATIVE_TS_ASYNC_INTRINSICS, NATIVE_TS_MAP_INTRINSICS, NATIVE_TS_SET_INTRINSICS } from "../features/ts/catalog.ts";

// Frame slots shared with the scheduler.
const SLOT_STATE = 0;
const SLOT_FLAGS = 1;
const SLOT_RESULT = 2;
const SLOT_ERROR = 3;
const SLOT_WAITERS = 4;
const SLOT_STEP = 5;
const SLOT_HANDLED = 6;
const FIRST_VAR_SLOT = 7;

/** Scheduler entry points, defined by the async feature's runtime module. */
export const NATIVE_ASYNC_SCHEDULER = {
  await: "__ntsc_async_await",
  resolve: "__ntsc_async_resolve",
  reject: "__ntsc_async_reject",
  drain: "__ntsc_async_drain",
  finish: "__ntsc_async_finish",
  unhandled: "__ntsc_async_unhandled",
} as const;

/** What a generator calls, defined by `features/async/runtime/generator.ts`. */
const GENERATOR_RUNTIME = { make: "__ntsc_generator_make", walk: "__ntsc_generator_walk" } as const;
/** And an async one, by `features/async/runtime/async-generator.ts`. */
const ASYNC_GENERATOR_RUNTIME = {
  make: "__ntsc_async_generator_make", yields: "__ntsc_async_generator_yield", delegate: "__ntsc_async_generator_delegate", end: "__ntsc_async_generator_end", fail: "__ntsc_async_generator_fail",
} as const;
// Its flags and the way it is resumed, as that runtime has them.
const GENERATOR_SUSPENDED = 0;
const GENERATOR_DONE = 1;
const GENERATOR_DELEGATES = 3;
const RESUME_RETURN = 2;

const DISPATCH_LABEL = "__ntsc_async_dispatch";
const ENV = "_env";
export const ENV_LOCAL = "__ntsc_async_env";
const FRAME = "__ntsc_frame";
const RESUME = "__ntsc_resume";
const IS_ERROR = "__ntsc_is_error";
const STATE = "__ntsc_state";
const VALUE = "__ntsc_value";
const ERROR_PENDING = "__ntsc_error_pending";
const OPERAND = "__ntsc_operand";
const REJECT = "__ntsc_reject";
const REJECTION = "__ntsc_rejection";
const CAUGHT = "__ntsc_caught";
const SAVE_MARKER = "__ntsc_async_save_marker";

// Completion record kinds of a try statement with a finally block.
const COMPLETION_NORMAL = 0;
const COMPLETION_RETURN = 1;
const COMPLETION_THROW = 2;
const COMPLETION_JUMP = 3;

// ── IR builders ──────────────────────────────────────────────────────────────

const lit = (value: number): IRNode => ({ kind: "Literal", value });
const ident = (name: string): IRIdentifier => ({ kind: "Identifier", name });
const undef = (): IRNode => ({ kind: "UndefinedLiteral" });
const call = (name: string, args: IRNode[]): IRNode => ({ kind: "Call", callee: ident(name), args });
const exprStmt = (ir: IRNode): TopLevelStmt => ({ kind: "expr", ir });
const assign = (name: string, value: IRNode): TopLevelStmt =>
  exprStmt({ kind: "Assignment", op: "assign", target: ident(name), value });
const decl = (name: string, initializer: IRNode): TopLevelStmt => ({ kind: "decl", name, initializer });
const strictEq = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "strictEq", left, right });
const not = (operand: IRNode): IRNode => ({ kind: "Unary", op: "not", operand });
const frameLoad = (slot: number): IRNode => call(NATIVE_TS_ASYNC_INTRINSICS.frameLoad, [ident(FRAME), lit(slot)]);
const frameStore = (slot: number, value: IRNode): TopLevelStmt =>
  exprStmt(call(NATIVE_TS_ASYNC_INTRINSICS.frameStore, [ident(FRAME), lit(slot), value]));
const jump = (state: number): TopLevelStmt[] => [
  assign(STATE, lit(state)),
  { kind: "continue", label: DISPATCH_LABEL },
];

const COMPOUND_TO_BINARY: Record<Exclude<AssignOp, "assign">, IRBinary["op"]> = {
  addAssign: "add",
  subAssign: "sub",
  mulAssign: "mul",
  divAssign: "div",
  modAssign: "mod",
  powAssign: "pow",
  bandAssign: "band",
  borAssign: "bor",
  bxorAssign: "bxor",
  shlAssign: "shl",
  shrAssign: "shr",
  ushrAssign: "ushr",
};

/** `super` as the parser writes it: the emitter needs it in place, and it is evaluated without effects. */
function isSuperRead(node: IRNode): boolean {
  return node.kind === "MemberAccess" && node.computed !== true && node.property === "super";
}

function containsAwait(node: IRNode): boolean {
  if (node.kind === "AwaitExpression") return true;
  let found = false;
  mapChildren(node, (child) => {
    if (!found && containsAwait(child)) found = true;
    return child;
  });
  return found;
}

function stmtsContain(stmts: readonly TopLevelStmt[], test: (stmt: TopLevelStmt) => boolean): boolean {
  return stmts.some((stmt) => stmtContains(stmt, test));
}

function stmtContains(stmt: TopLevelStmt, test: (stmt: TopLevelStmt) => boolean): boolean {
  if (test(stmt)) return true;
  switch (stmt.kind) {
    case "if":
      return stmtsContain(stmt.then, test) || (stmt.else ? stmtsContain(stmt.else, test) : false);
    case "while":
    case "doWhile":
    case "forIn":
    case "forOf":
      return stmtsContain(stmt.body, test);
    case "for":
      return stmtsContain(stmt.init, test) || stmtsContain(stmt.body, test);
    case "switch":
      return stmt.clauses.some((clause) => stmtsContain(clause.body, test));
    case "try":
      return stmtsContain(stmt.tryBody, test) ||
        (stmt.catchClause ? stmtsContain(stmt.catchClause.body, test) : false) ||
        (stmt.finallyBlock ? stmtsContain(stmt.finallyBlock, test) : false);
    default:
      return false;
  }
}

function stmtExpressions(stmt: TopLevelStmt): IRNode[] {
  switch (stmt.kind) {
    case "expr":
      return [stmt.ir];
    case "decl":
      return [stmt.initializer];
    case "return":
      return stmt.value ? [stmt.value] : [];
    case "throw":
      return [stmt.expression];
    case "if":
    case "while":
    case "doWhile":
      return [stmt.condition];
    case "for":
      return stmt.update ? [stmt.condition, stmt.update] : [stmt.condition];
    case "forIn":
      return [stmt.object];
    case "forOf":
      return [stmt.iterable];
    case "switch":
      return [stmt.discriminant, ...stmt.clauses.flatMap((clause) => clause.type === "case" ? [clause.value] : [])];
    default:
      return [];
  }
}

const stmtHasAwait = (stmt: TopLevelStmt): boolean =>
  stmtContains(stmt, (inner) => stmtExpressions(inner).some(containsAwait));

/** A break/continue that leaves `stmt`, so the jump target is outside it. */
function hasEscapingJump(stmt: TopLevelStmt): boolean {
  const walk = (stmts: readonly TopLevelStmt[], labels: string[], loops: number, breakables: number): boolean =>
    stmts.some((inner) => visit(inner, labels, loops, breakables));
  const visit = (inner: TopLevelStmt, labels: string[], loops: number, breakables: number): boolean => {
    switch (inner.kind) {
      case "break":
        return inner.label ? !labels.includes(inner.label) : breakables === 0;
      case "continue":
        return inner.label ? !labels.includes(inner.label) : loops === 0;
      case "if":
        return walk(inner.then, labels, loops, breakables) ||
          (inner.else ? walk(inner.else, labels, loops, breakables) : false);
      case "while":
      case "doWhile":
      case "forIn":
      case "forOf":
      case "for": {
        const next = inner.label ? [...labels, inner.label] : labels;
        const body = inner.kind === "for" ? [...inner.init, ...inner.body] : inner.body;
        return walk(body, next, loops + 1, breakables + 1);
      }
      case "switch": {
        const next = inner.label ? [...labels, inner.label] : labels;
        return inner.clauses.some((clause) => walk(clause.body, next, loops, breakables + 1));
      }
      case "try":
        return walk(inner.tryBody, labels, loops, breakables) ||
          (inner.catchClause ? walk(inner.catchClause.body, labels, loops, breakables) : false) ||
          (inner.finallyBlock ? walk(inner.finallyBlock, labels, loops, breakables) : false);
      default:
        return false;
    }
  };
  return visit(stmt, [], 0, 0);
}

/** The iterator of a Map or of a Set, made for this loop: it has no `length` to count to. */
function collectionWalk(iterable: IRNode): { readonly iterMore: string; readonly iterTake: string } | null {
  if (iterable.kind !== "Call" || iterable.callee.kind !== "Identifier") return null;
  const made = iterable.callee.name;
  for (const names of [NATIVE_TS_MAP_INTRINSICS, NATIVE_TS_SET_INTRINSICS]) {
    if (made === names.entries || made === names.keys || made === names.values) return names;
  }
  return null;
}

/** Can run as ordinary code inside one state. */
function isSelfContained(stmt: TopLevelStmt): boolean {
  return !stmtHasAwait(stmt) &&
    !stmtContains(stmt, (inner) => inner.kind === "return") &&
    !hasEscapingJump(stmt);
}

// ── Borders ──────────────────────────────────────────────────────────────────

/** Where the body meets who runs it: the promise queue, or who calls `next()`. The statements end the step. */
interface Border {
  /** What `yield` and `return` give is waited for first. */
  readonly waits?: true;
  /** What the call gives, when it is not the frame. */
  readonly make?: string;
  /** The state to go on from and the variables are saved; the operand is in OPERAND. */
  suspend(yields: IRAwaitExpression["yields"]): TopLevelStmt[];
  settle(value: IRNode): TopLevelStmt[];
  /** REJECTION left the body. */
  fail(place: string): TopLevelStmt[];
}

const PROMISE_BORDER: Border = {
  suspend: () => [exprStmt(call(NATIVE_ASYNC_SCHEDULER.await, [ident(OPERAND), ident(FRAME)])), { kind: "return" }],
  settle: (value) => [exprStmt(call(NATIVE_ASYNC_SCHEDULER.resolve, [ident(FRAME), value])), { kind: "return" }],
  fail: (place) => [exprStmt(call(NATIVE_ASYNC_SCHEDULER.reject, [ident(FRAME), ident(REJECTION), { kind: "StringLiteral", value: place }])), { kind: "return" }],
};

const GENERATOR_BORDER: Border = {
  make: GENERATOR_RUNTIME.make,
  suspend: (yields) => yields === "delegate"
    ? [frameStore(SLOT_ERROR, call(GENERATOR_RUNTIME.walk, [ident(OPERAND)])), frameStore(SLOT_FLAGS, lit(GENERATOR_DELEGATES)), { kind: "return" }]
    : [frameStore(SLOT_FLAGS, lit(GENERATOR_SUSPENDED)), { kind: "return", value: ident(OPERAND) }],
  settle: (value) => [assign(OPERAND, value), frameStore(SLOT_FLAGS, lit(GENERATOR_DONE)), { kind: "return", value: ident(OPERAND) }],
  fail: () => [frameStore(SLOT_FLAGS, lit(GENERATOR_DONE)), { kind: "throw", expression: ident(REJECTION) }],
};

const ASYNC_GENERATOR_BORDER: Border = {
  waits: true,
  make: ASYNC_GENERATOR_RUNTIME.make,
  suspend: (yields) => yields === undefined ? PROMISE_BORDER.suspend(yields)
    : [yields === "start" ? frameStore(SLOT_FLAGS, lit(GENERATOR_SUSPENDED))
      : exprStmt(call(yields === "delegate" ? ASYNC_GENERATOR_RUNTIME.delegate : ASYNC_GENERATOR_RUNTIME.yields, [ident(FRAME), ident(OPERAND)])), { kind: "return" }],
  settle: (value) => [exprStmt(call(ASYNC_GENERATOR_RUNTIME.end, [ident(FRAME), value])), { kind: "return" }],
  fail: (place) => [exprStmt(call(ASYNC_GENERATOR_RUNTIME.fail, [ident(FRAME), ident(REJECTION), { kind: "StringLiteral", value: place }])), { kind: "return" }],
};

const borderOf = ({ generator }: IRFunctionDeclaration): Border =>
  generator === undefined ? PROMISE_BORDER : generator === "async" ? ASYNC_GENERATOR_BORDER : GENERATOR_BORDER;

// ── Flattening ───────────────────────────────────────────────────────────────

interface Region {
  part: "try" | "catch" | "finally";
  catchState: number | null;
  catchVar: string | null;
  finallyState: number | null;
  kindVar: string;
  valueVar: string;
  targetVar: string;
  jumpTargets: Array<{ state: number; depth: number }>;
}

interface JumpTarget {
  label?: string;
  isLoop: boolean;
  breakState: number;
  continueState: number;
  depth: number;
}

interface FinallyHandler { kind: "finally"; state: number; kindVar: string; valueVar: string }
type Handler = { kind: "catch"; state: number; catchVar: string | null } | FinallyHandler;

class AsyncFlattener {
  readonly states: TopLevelStmt[][] = [];
  readonly handlers: Array<Handler | null> = [];
  readonly vars: string[] = [];
  /** The `finally` around each `yield`, by the state that goes on from it: where a resumption that returns goes. */
  readonly returns = new Map<number, FinallyHandler>();
  usesEnv = false;
  private current = 0;
  private closed = false;
  private readonly regions: Region[] = [];
  private readonly targets: JumpTarget[] = [];
  private readonly scopes: Array<Map<string, string>> = [];
  private readonly usedNames = new Set<string>();
  private tempCounter = 0;

  constructor(readonly fnName: string, params: readonly string[], private readonly border: Border) {
    this.scopes.push(new Map());
    for (const param of params) this.declare(param);
    this.enter(this.newState());
  }

  // States

  newState(): number {
    this.states.push([]);
    this.handlers.push(null);
    return this.states.length - 1;
  }

  /** Makes `state` current; its handler is the try region it is built in. */
  enter(state: number): void {
    this.current = state;
    this.closed = false;
    this.handlers[state] = this.handler();
  }

  private handler(): Handler | null {
    for (let index = this.regions.length - 1; index >= 0; index--) {
      const region = this.regions[index]!;
      if (region.part === "try" && region.catchState !== null) {
        return { kind: "catch", state: region.catchState, catchVar: region.catchVar };
      }
      if (region.part !== "finally" && region.finallyState !== null) {
        return { kind: "finally", state: region.finallyState, kindVar: region.kindVar, valueVar: region.valueVar };
      }
    }
    return null;
  }

  emit(stmt: TopLevelStmt): void {
    // Code after a jump is unreachable but still has to compile: park it.
    if (this.closed) this.enter(this.newState());
    this.states[this.current]!.push(stmt);
  }

  jumpTo(state: number): void {
    for (const stmt of jump(state)) this.emit(stmt);
    this.closed = true;
  }

  private emitIf(condition: IRNode, then: TopLevelStmt[], otherwise?: TopLevelStmt[]): void {
    this.emit({ kind: "if", condition, then, else: otherwise });
  }

  // Variables

  declare(name: string): string {
    let unique = name;
    for (let n = 1; this.usedNames.has(unique); n++) unique = `${name}__a${n}`;
    this.usedNames.add(unique);
    this.vars.push(unique);
    this.scopes[this.scopes.length - 1]!.set(name, unique);
    return unique;
  }

  temp(): string {
    let name = `__ntsc_at${this.tempCounter++}`;
    while (this.usedNames.has(name)) name = `__ntsc_at${this.tempCounter++}`;
    this.usedNames.add(name);
    this.vars.push(name);
    return name;
  }

  private isLocal(name: string): boolean {
    return name === ENV_LOCAL || this.usedNames.has(name);
  }

  private resolve(name: string): string | null {
    for (let index = this.scopes.length - 1; index >= 0; index--) {
      const found = this.scopes[index]!.get(name);
      if (found !== undefined) return found;
    }
    return null;
  }

  pushScope(): void {
    this.scopes.push(new Map());
  }

  popScope(): void {
    this.scopes.pop();
  }

  // Renaming: function-level variables may have been made unique, and `_env`
  // becomes a saved variable (the step function's own `_env` is empty).

  rename(node: IRNode, shadowed: ReadonlyArray<ReadonlySet<string>> = []): IRNode {
    if (node.kind === "Identifier") {
      if (node.name === ENV) {
        this.usesEnv = true;
        return { ...node, name: ENV_LOCAL };
      }
      if (shadowed.some((set) => set.has(node.name))) return node;
      const resolved = this.resolve(node.name);
      return resolved !== null && resolved !== node.name ? { ...node, name: resolved } : node;
    }
    return mapChildren(node, (child) => this.rename(child, shadowed));
  }

  /** A statement kept native: rename references, honoring its own block scopes. */
  renameNative(stmt: TopLevelStmt, shadowed: Array<Set<string>> = []): TopLevelStmt {
    const expr = (node: IRNode): IRNode => this.rename(node, shadowed);
    const block = (stmts: TopLevelStmt[], extra: string[] = []): TopLevelStmt[] => {
      const scope = new Set(extra);
      const inner = [...shadowed, scope];
      return stmts.map((child) => {
        const renamed = this.renameNative(child, inner);
        if (child.kind === "decl") scope.add(child.name);
        return renamed;
      });
    };
    switch (stmt.kind) {
      case "expr":
        return { ...stmt, ir: expr(stmt.ir) };
      case "decl":
        return { ...stmt, initializer: expr(stmt.initializer) };
      case "throw":
        return { ...stmt, expression: expr(stmt.expression) };
      case "if":
        return { ...stmt, condition: expr(stmt.condition), then: block(stmt.then), else: stmt.else ? block(stmt.else) : undefined };
      case "while":
      case "doWhile":
        return { ...stmt, condition: expr(stmt.condition), body: block(stmt.body) };
      case "for": {
        const scope = new Set<string>();
        const inner = [...shadowed, scope];
        const init = stmt.init.map((child) => {
          const renamed = this.renameNative(child, inner);
          if (child.kind === "decl") scope.add(child.name);
          return renamed;
        });
        return {
          ...stmt,
          init,
          condition: this.rename(stmt.condition, inner),
          update: stmt.update ? this.rename(stmt.update, inner) : null,
          body: stmt.body.map((child) => this.renameNative(child, [...inner, new Set<string>()])),
        };
      }
      case "forIn":
        return { ...stmt, object: expr(stmt.object), body: block(stmt.body, [stmt.variable]) };
      case "forOf":
        return { ...stmt, iterable: expr(stmt.iterable), body: block(stmt.body, [stmt.variable]) };
      case "switch": {
        const scope = new Set<string>();
        const inner = [...shadowed, scope];
        return {
          ...stmt,
          discriminant: expr(stmt.discriminant),
          clauses: stmt.clauses.map((clause) => {
            const body = clause.body.map((child) => {
              const renamed = this.renameNative(child, inner);
              if (child.kind === "decl") scope.add(child.name);
              return renamed;
            });
            return clause.type === "case" ? { ...clause, value: this.rename(clause.value, inner), body } : { ...clause, body };
          }),
        };
      }
      case "try":
        return {
          ...stmt,
          tryBody: block(stmt.tryBody),
          catchClause: stmt.catchClause
            ? { ...stmt.catchClause, body: block(stmt.catchClause.body, stmt.catchClause.variable ? [stmt.catchClause.variable] : []) }
            : undefined,
          finallyBlock: stmt.finallyBlock ? block(stmt.finallyBlock) : undefined,
        };
      default:
        return stmt;
    }
  }

  // Awaits

  /** Suspends on `operand` (await-free); returns the variable holding the result, "" when nobody reads it. */
  emitAwait(operand: IRNode, yields?: IRAwaitExpression["yields"], read = true): string {
    if (yields === "value" && this.border.waits === true) operand = ident(this.emitAwait(operand));
    const result = read ? this.temp() : "";
    this.emit(assign(OPERAND, operand));
    this.emit(exprStmt(call(SAVE_MARKER, [])));
    const resume = this.newState();
    this.emit(frameStore(SLOT_STATE, lit(resume)));
    for (const stmt of this.border.suspend(yields)) this.emit(stmt);
    this.closed = true;
    this.enter(resume);
    const around = yields === undefined ? null : this.finallyAround();
    if (around !== null) this.returns.set(resume, around);
    if (read) this.emit(assign(result, ident(VALUE)));
    return result;
  }

  /** Keeps an already evaluated operand stable across a later await. */
  private spill(node: IRNode): IRNode {
    switch (node.kind) {
      case "Literal":
      case "StringLiteral":
      case "BooleanLiteral":
      case "NullLiteral":
      case "UndefinedLiteral":
        return node;
      case "Identifier":
        // Only this function's own variables can change during an await; module
        // bindings and native imports (`console`, `mem`) must stay as written.
        if (node.name.startsWith("__ntsc_at") || !this.isLocal(node.name)) return node;
        break;
      default:
        break;
    }
    const name = this.temp();
    this.emit(assign(name, node));
    return ident(name);
  }

  /** Evaluates `nodes` in order; operands before the last await are spilled. */
  private hoistInOrder(nodes: readonly IRNode[]): IRNode[] {
    let last = -1;
    nodes.forEach((node, index) => {
      if (containsAwait(node)) last = index;
    });
    return nodes.map((node, index) => {
      const value = this.hoist(node);
      return index < last ? this.spill(value) : value;
    });
  }

  private hoistMember(node: IRNode & { kind: "MemberAccess" }, spillObject: boolean): IRNode {
    const propertyHasAwait = typeof node.property !== "string" && containsAwait(node.property);
    let object = this.hoist(node.object);
    if (spillObject || propertyHasAwait) object = this.spill(object);
    let property = node.property;
    if (typeof property !== "string") {
      property = this.hoist(property);
      if (spillObject) property = this.spill(property);
    }
    return { ...node, object, property };
  }

  /** Returns an await-free expression; awaits and their operands run first, in order. */
  hoist(node: IRNode): IRNode {
    if (!containsAwait(node)) return node;
    switch (node.kind) {
      case "AwaitExpression":
        return ident(this.emitAwait(this.hoist(node.operand), node.yields));

      case "Binary": {
        if (node.op === "and" || node.op === "or") {
          const result = this.temp();
          this.emit(assign(result, this.hoist(node.left)));
          const right = this.newState();
          const end = this.newState();
          const evaluateRight = node.op === "and" ? ident(result) : not(ident(result));
          this.emitIf(evaluateRight, jump(right));
          this.jumpTo(end);
          this.enter(right);
          this.emit(assign(result, this.hoist(node.right)));
          this.jumpTo(end);
          this.enter(end);
          return ident(result);
        }
        const [left, right] = this.hoistInOrder([node.left, node.right]);
        return { ...node, left: left!, right: right! };
      }

      case "NullishCoalescing": {
        const result = this.temp();
        this.emit(assign(result, this.hoist(node.left)));
        const right = this.newState();
        const end = this.newState();
        const nullish: IRNode = {
          kind: "Binary",
          op: "or",
          left: strictEq(ident(result), { kind: "NullLiteral" }),
          right: strictEq(ident(result), undef()),
        };
        this.emitIf(nullish, jump(right));
        this.jumpTo(end);
        this.enter(right);
        this.emit(assign(result, this.hoist(node.right)));
        this.jumpTo(end);
        this.enter(end);
        return ident(result);
      }

      case "Conditional": {
        const result = this.temp();
        const condition = this.hoist(node.condition);
        const consequent = this.newState();
        const alternate = this.newState();
        const end = this.newState();
        this.emitIf(condition, jump(consequent), jump(alternate));
        this.closed = true;
        this.enter(consequent);
        this.emit(assign(result, this.hoist(node.consequent)));
        this.jumpTo(end);
        this.enter(alternate);
        this.emit(assign(result, this.hoist(node.alternate)));
        this.jumpTo(end);
        this.enter(end);
        return ident(result);
      }

      case "Call": {
        const argsHaveAwait = node.args.some(containsAwait) || (node.thisArg ? containsAwait(node.thisArg) : false);
        let callee = node.callee;
        // The receiver of a method is in the node twice, in the callee and as `this`, and is one evaluation: the emitter makes it from
        // `thisArg` alone. Hoisting each would run it twice (`(await login()).json()` would log in twice).
        if (node.thisArg !== undefined && (callee.kind === "MemberAccess" || callee.kind === "LoadField")) {
          // `super` is read where it is written: a copy of it is an object like any other, and the method would run on it.
          if (isSuperRead(node.thisArg)) return { ...node, args: this.hoistInOrder(node.args) };
          const property = callee.kind === "MemberAccess" && typeof callee.property !== "string" ? callee.property : null;
          const later = property !== null && containsAwait(property) || node.args.some(containsAwait);
          const hoisted = this.hoist(node.thisArg);
          const thisArg = later ? this.spill(hoisted) : hoisted;
          if (property !== null) {
            const key = this.hoist(property);
            callee = { ...callee, object: thisArg, property: node.args.some(containsAwait) ? this.spill(key) : key } as typeof callee;
          } else {
            callee = { ...callee, object: thisArg };
          }
          return { ...node, callee, args: this.hoistInOrder(node.args), thisArg };
        }
        if (callee.kind === "MemberAccess") {
          callee = this.hoistMember(callee, argsHaveAwait);
        } else if (callee.kind !== "Identifier") {
          callee = this.hoist(callee);
          if (argsHaveAwait) callee = this.spill(callee);
        }
        const operands = node.thisArg ? [node.thisArg, ...node.args] : [...node.args];
        const hoisted = this.hoistInOrder(operands);
        const thisArg = node.thisArg ? hoisted.shift() : undefined;
        return { ...node, callee, args: hoisted, thisArg };
      }

      case "MemberAccess":
        return this.hoistMember(node, false);

      case "Assignment": {
        if (node.target.kind === "Identifier") {
          if (node.op === "assign") return { ...node, value: this.hoist(node.value) };
          // JavaScript reads the target before evaluating the right-hand side.
          const old = this.spill(node.target);
          const value = this.hoist(node.value);
          return {
            ...node,
            op: "assign",
            value: operationNode(COMPOUND_TO_BINARY[node.op], old, value),
          };
        }
        const target = this.hoistMember(node.target, true) as typeof node.target;
        if (node.op === "assign") return { ...node, target, value: this.hoist(node.value) };
        const old = this.spill(target);
        const value = this.hoist(node.value);
        return {
          ...node,
          op: "assign",
          target,
          value: operationNode(COMPOUND_TO_BINARY[node.op], old, value),
        };
      }

      case "PostfixIncDec":
      case "PrefixIncDec":
        if (node.target.kind === "MemberAccess") {
          return { ...node, target: this.hoistMember(node.target, false) as typeof node.target };
        }
        return node;

      case "ObjectLiteral": {
        const properties = [...node.properties];
        const written = writtenOrder(node).flatMap((index) => { const property = properties[index]; return property === undefined ? [] : [{ index, property }]; });
        this.hoistInOrder(written.map(({ property }) => property.value)).forEach((value, at) => {
          const one = written[at];
          if (one !== undefined) properties[one.index] = { ...one.property, value };
        });
        return { ...node, properties };
      }

      case "ArrayLiteral":
        return { ...node, elements: this.hoistInOrder(node.elements) };

      case "TemplateLiteral":
        return { ...node, expressions: this.hoistInOrder(node.expressions) };

      case "TaggedTemplate": {
        const [tag, ...expressions] = this.hoistInOrder([node.tag, ...node.expressions]);
        return { ...node, tag: tag!, expressions };
      }

      case "Unary":
        return { ...node, operand: this.hoist(node.operand) };

      case "StoreField": {
        const [object, value] = this.hoistInOrder([node.object, node.value]);
        return { ...node, object: object!, value: value! };
      }

      default:
        return mapChildren(node, (child) => this.hoist(child));
    }
  }

  // Control transfer

  private routeJump(state: number, depth: number): void {
    for (let index = this.regions.length - 1; index >= depth; index--) {
      const region = this.regions[index]!;
      if (region.finallyState !== null && region.part !== "finally") {
        this.emit(assign(region.kindVar, lit(COMPLETION_JUMP)));
        this.emit(assign(region.targetVar, lit(state)));
        if (!region.jumpTargets.some((target) => target.state === state)) {
          region.jumpTargets.push({ state, depth });
        }
        this.jumpTo(region.finallyState);
        return;
      }
    }
    this.jumpTo(state);
  }

  /** The `finally` that a return from here runs first. */
  private finallyAround(): FinallyHandler | null {
    const region = this.regions.findLast((one) => one.finallyState !== null && one.part !== "finally");
    return region === undefined || region.finallyState === null ? null : { kind: "finally", state: region.finallyState, kindVar: region.kindVar, valueVar: region.valueVar };
  }

  emitReturn(value: IRNode): void {
    const around = this.finallyAround();
    if (around !== null) {
      this.emit(assign(around.valueVar, value));
      this.emit(assign(around.kindVar, lit(COMPLETION_RETURN)));
      this.jumpTo(around.state);
      return;
    }
    for (const stmt of this.border.settle(value)) this.emit(stmt);
    this.closed = true;
  }

  private findTarget(kind: "break" | "continue", label?: string): JumpTarget {
    for (let index = this.targets.length - 1; index >= 0; index--) {
      const target = this.targets[index]!;
      if (label !== undefined ? target.label === label : kind === "break" || target.isLoop) {
        if (kind === "continue" && !target.isLoop) continue;
        return target;
      }
    }
    throw new Error(`[async] ${kind}${label ? ` ${label}` : ""} sem alvo em '${this.fnName}'`);
  }

  // Statements

  flattenBlock(stmts: readonly TopLevelStmt[]): void {
    this.pushScope();
    for (const stmt of stmts) this.flatten(stmt);
    this.popScope();
  }

  flatten(stmt: TopLevelStmt): void {
    switch (stmt.kind) {
      case "decl": {
        const value = this.hoist(this.rename(stmt.initializer));
        this.emit(assign(this.declare(stmt.name), value));
        return;
      }
      case "expr": {
        if (stmt.ir.kind === "AwaitExpression" && stmt.ir.yields !== undefined) {
          this.emitAwait(this.hoist(this.rename(stmt.ir.operand)), stmt.ir.yields, false);
          return;
        }
        const value = this.hoist(this.rename(stmt.ir));
        if (!(value.kind === "Identifier" && value.name.startsWith("__ntsc_at"))) this.emit(exprStmt(value));
        return;
      }
      case "return":
        if (stmt.value !== undefined && this.border.waits === true) this.emitReturn(ident(this.emitAwait(this.hoist(this.rename(stmt.value)))));
        else this.emitReturn(stmt.value ? this.hoist(this.rename(stmt.value)) : undef());
        return;
      case "throw":
        this.emit({ ...stmt, expression: this.hoist(this.rename(stmt.expression)) });
        this.closed = true;
        return;
      case "break":
      case "continue": {
        const target = this.findTarget(stmt.kind, stmt.label);
        this.routeJump(stmt.kind === "break" ? target.breakState : target.continueState, target.depth);
        return;
      }
      default:
        break;
    }

    if (isSelfContained(stmt)) {
      this.emit(this.renameNative(stmt));
      return;
    }

    switch (stmt.kind) {
      case "if": {
        const condition = this.hoist(this.rename(stmt.condition));
        const then = this.newState();
        const otherwise = stmt.else ? this.newState() : -1;
        const end = this.newState();
        this.emitIf(condition, jump(then), jump(otherwise >= 0 ? otherwise : end));
        this.closed = true;
        this.enter(then);
        this.flattenBlock(stmt.then);
        this.jumpTo(end);
        if (stmt.else) {
          this.enter(otherwise);
          this.flattenBlock(stmt.else);
          this.jumpTo(end);
        }
        this.enter(end);
        return;
      }

      case "while": {
        const head = this.newState();
        const end = this.newState();
        this.jumpTo(head);
        this.enter(head);
        this.emitIf(not(this.hoist(this.rename(stmt.condition))), jump(end));
        this.targets.push({ label: stmt.label, isLoop: true, breakState: end, continueState: head, depth: this.regions.length });
        this.flattenBlock(stmt.body);
        this.targets.pop();
        this.jumpTo(head);
        this.enter(end);
        return;
      }

      case "doWhile": {
        const body = this.newState();
        const test = this.newState();
        const end = this.newState();
        this.jumpTo(body);
        this.enter(body);
        this.targets.push({ label: stmt.label, isLoop: true, breakState: end, continueState: test, depth: this.regions.length });
        this.flattenBlock(stmt.body);
        this.targets.pop();
        this.jumpTo(test);
        this.enter(test);
        this.emitIf(this.hoist(this.rename(stmt.condition)), jump(body));
        this.jumpTo(end);
        this.enter(end);
        return;
      }

      case "for": {
        this.pushScope();
        for (const init of stmt.init) this.flatten(init);
        const head = this.newState();
        const update = this.newState();
        const end = this.newState();
        this.jumpTo(head);
        this.enter(head);
        this.emitIf(not(this.hoist(this.rename(stmt.condition))), jump(end));
        this.targets.push({ label: stmt.label, isLoop: true, breakState: end, continueState: update, depth: this.regions.length });
        this.flattenBlock(stmt.body);
        this.targets.pop();
        this.jumpTo(update);
        this.enter(update);
        if (stmt.update) {
          const value = this.hoist(this.rename(stmt.update));
          this.emit(exprStmt(value));
        }
        this.jumpTo(head);
        this.popScope();
        this.enter(end);
        return;
      }

      case "forOf": {
        const walk = collectionWalk(stmt.iterable);
        if (walk !== null) {
          const held = this.temp();
          this.emit(assign(held, this.hoist(this.rename(stmt.iterable))));
          this.flatten({
            kind: "while", label: stmt.label, condition: call(walk.iterMore, [ident(held)]),
            body: [{ kind: "decl", name: stmt.variable, initializer: call(walk.iterTake, [ident(held)]) }, ...stmt.body],
          });
          return;
        }
        this.pushScope();
        const items = this.temp();
        const index = this.temp();
        this.emit(assign(items, this.hoist(this.rename(stmt.iterable))));
        this.emit(assign(index, lit(0)));
        const head = this.newState();
        const update = this.newState();
        const end = this.newState();
        this.jumpTo(head);
        this.enter(head);
        const done: IRNode = {
          kind: "Binary",
          op: "ge",
          left: ident(index),
          right: { kind: "MemberAccess", object: ident(items), property: "length", computed: false },
        };
        this.emitIf(done, jump(end));
        const variable = this.declare(stmt.variable);
        this.emit(assign(variable, { kind: "MemberAccess", object: ident(items), property: ident(index), computed: true }));
        this.targets.push({ label: stmt.label, isLoop: true, breakState: end, continueState: update, depth: this.regions.length });
        this.flattenBlock(stmt.body);
        this.targets.pop();
        this.jumpTo(update);
        this.enter(update);
        this.emit(assign(index, { kind: "Binary", op: "add", left: ident(index), right: lit(1) }));
        this.jumpTo(head);
        this.popScope();
        this.enter(end);
        return;
      }

      case "forIn":
        throw new Error(`\`for...in\` com await, return ou salto para fora do laço ainda não é suportado numa função async; percorra \`for (const chave of Object.keys(objeto))\` at ${stmt.loc?.file ?? "unknown"}:${stmt.loc?.line ?? "?"}:${(stmt.loc?.column ?? 0) + 1}`);

      case "switch": {
        const discriminant = this.temp();
        this.emit(assign(discriminant, this.hoist(this.rename(stmt.discriminant))));
        const end = this.newState();
        const bodies = stmt.clauses.map(() => this.newState());
        let fallback = end;
        stmt.clauses.forEach((clause, index) => {
          if (clause.type === "default") {
            fallback = bodies[index]!;
            return;
          }
          const value = this.hoist(this.rename(clause.value));
          this.emitIf(strictEq(ident(discriminant), value), jump(bodies[index]!));
        });
        this.jumpTo(fallback);
        this.targets.push({ label: stmt.label, isLoop: false, breakState: end, continueState: -1, depth: this.regions.length });
        this.pushScope();
        stmt.clauses.forEach((clause, index) => {
          this.enter(bodies[index]!);
          for (const inner of clause.body) this.flatten(inner);
          this.jumpTo(index + 1 < bodies.length ? bodies[index + 1]! : end);
        });
        this.popScope();
        this.targets.pop();
        this.enter(end);
        return;
      }

      case "try":
        this.flattenTry(stmt);
        return;

      default:
        this.emit(this.renameNative(stmt));
    }
  }

  private flattenTry(stmt: TopLevelStmt & { kind: "try" }): void {
    const after = this.newState();
    const hasFinally = stmt.finallyBlock !== undefined;
    const region: Region = {
      part: "try",
      catchState: stmt.catchClause ? this.newState() : null,
      catchVar: stmt.catchClause?.variable ? this.temp() : null,
      finallyState: hasFinally ? this.newState() : null,
      kindVar: hasFinally ? this.temp() : "",
      valueVar: hasFinally ? this.temp() : "",
      targetVar: hasFinally ? this.temp() : "",
      jumpTargets: [],
    };
    const leave = (): void => {
      if (hasFinally) {
        this.emit(assign(region.kindVar, lit(COMPLETION_NORMAL)));
        this.jumpTo(region.finallyState!);
      } else {
        this.jumpTo(after);
      }
    };

    this.regions.push(region);
    const body = this.newState();
    this.jumpTo(body);
    this.enter(body);
    this.flattenBlock(stmt.tryBody);
    leave();

    if (stmt.catchClause) {
      region.part = "catch";
      this.enter(region.catchState!);
      this.pushScope();
      if (stmt.catchClause.variable && region.catchVar) {
        this.scopes[this.scopes.length - 1]!.set(stmt.catchClause.variable, region.catchVar);
      }
      this.flattenBlock(stmt.catchClause.body);
      this.popScope();
      leave();
    }

    if (!hasFinally) {
      this.regions.pop();
      this.enter(after);
      return;
    }

    region.part = "finally";
    this.enter(region.finallyState!);
    this.flattenBlock(stmt.finallyBlock!);
    this.regions.pop();
    // The completion continues in the enclosing context.
    const dispatch = this.newState();
    this.jumpTo(dispatch);
    this.enter(dispatch);
    const kind = ident(region.kindVar);
    this.emitIf(strictEq(kind, lit(COMPLETION_NORMAL)), jump(after));
    this.emitIf(strictEq(kind, lit(COMPLETION_THROW)), [{ kind: "throw", expression: ident(region.valueVar) }]);
    const returning = this.newState();
    this.emitIf(strictEq(kind, lit(COMPLETION_RETURN)), jump(returning));
    const jumps = region.jumpTargets.map((target) => ({ ...target, via: this.newState() }));
    for (const target of jumps) {
      this.emitIf(strictEq(ident(region.targetVar), lit(target.state)), jump(target.via));
    }
    this.jumpTo(after);
    this.enter(returning);
    this.emitReturn(ident(region.valueVar));
    for (const target of jumps) {
      this.enter(target.via);
      this.routeJump(target.state, target.depth);
    }
    this.enter(after);
  }

  /** Falls off the end of the body: resolves with undefined. */
  finish(): void {
    if (!this.closed) this.emitReturn(undef());
  }
}

// ── Function generation ──────────────────────────────────────────────────────

function expandSaves(stmts: TopLevelStmt[], saves: TopLevelStmt[]): TopLevelStmt[] {
  return stmts.flatMap((stmt) =>
    stmt.kind === "expr" && stmt.ir.kind === "Call" && stmt.ir.callee.kind === "Identifier" &&
      stmt.ir.callee.name === SAVE_MARKER
      ? saves
      : [stmt]);
}

/**
 * A call-bound async function reads its `this` in its first statement. That
 * read belongs to the constructor (the function the caller actually calls);
 * the step function sees the value through the frame, like a parameter.
 */
function splitCallThis(fn: IRFunctionDeclaration): { thisDecl: TopLevelStmt | null; body: TopLevelStmt[] } {
  const first = fn.body[0];
  if (
    fn.bindsThis === true && first !== undefined && first.kind === "decl" && first.initializer.kind === "Call" &&
    first.initializer.callee.kind === "Identifier" && first.initializer.callee.name === NATIVE_CALL_THIS_INTRINSIC
  ) {
    return { thisDecl: first, body: fn.body.slice(1) };
  }
  return { thisDecl: null, body: fn.body };
}

/** A generator resumed by `return(value)`: the `finally` around its `yield` runs, or it ends there. */
function resumedToReturn(returns: ReadonlyMap<number, FinallyHandler>, border: Border): TopLevelStmt {
  const clauses = [...returns].map(([state, around]): IRSwitchClause => ({
    type: "case",
    value: lit(state),
    body: [
      assign(around.kindVar, lit(COMPLETION_RETURN)),
      assign(around.valueVar, ident(VALUE)),
      assign(STATE, lit(around.state)),
      assign(ERROR_PENDING, lit(0)),
      { kind: "break" },
    ],
  }));
  return {
    kind: "if",
    condition: strictEq(ident(ERROR_PENDING), lit(RESUME_RETURN)),
    then: [{ kind: "switch", discriminant: ident(STATE), clauses: [...clauses, { type: "default", body: border.settle(ident(VALUE)) }] }],
  };
}

/** The parameters evaluate something: it runs when the generator is made, before any `next()`. */
const startsAtCall = (body: readonly TopLevelStmt[]): boolean =>
  body.some((stmt) => stmt.kind === "expr" && stmt.ir.kind === "AwaitExpression" && stmt.ir.yields === "start");

function transformAsyncFn(fn: IRFunctionDeclaration): IRFunctionDeclaration[] {
  const border = borderOf(fn);
  const stepName = `__ntsc_async_${fn.name}_step`;
  const { thisDecl, body } = splitCallThis(fn);
  const inputs = thisDecl !== null && thisDecl.kind === "decl" ? [...fn.params, thisDecl.name] : fn.params;
  const flattener = new AsyncFlattener(fn.name, inputs, border);
  for (const stmt of body) flattener.flatten(stmt);
  flattener.finish();

  const vars = flattener.usesEnv ? [...flattener.vars, ENV_LOCAL] : [...flattener.vars];
  const slotOf = new Map(vars.map((name, index) => [name, FIRST_VAR_SLOT + index]));
  const saves = vars.map((name) => frameStore(slotOf.get(name)!, ident(name)));

  const clauses: IRSwitchClause[] = flattener.states.map((stmts, state) => ({
    type: "case",
    value: lit(state),
    body: expandSaves(stmts, saves),
  }));

  const routing: IRSwitchClause[] = [];
  flattener.handlers.forEach((handler, state) => {
    if (handler === null) return;
    const body: TopLevelStmt[] = handler.kind === "catch"
      ? [
        ...(handler.catchVar ? [assign(handler.catchVar, ident(CAUGHT))] : []),
        assign(STATE, lit(handler.state)),
      ]
      : [
        assign(handler.kindVar, lit(COMPLETION_THROW)),
        assign(handler.valueVar, ident(CAUGHT)),
        assign(STATE, lit(handler.state)),
      ];
    routing.push({ type: "case", value: lit(state), body: [...body, { kind: "break" }] });
  });
  routing.push({
    type: "default",
    body: [assign(REJECT, lit(1)), assign(REJECTION, ident(CAUGHT)), { kind: "break" }],
  });

  const stepBody: TopLevelStmt[] = [
    decl(STATE, frameLoad(SLOT_STATE)),
    ...vars.map((name) => decl(name, frameLoad(slotOf.get(name)!))),
    decl(VALUE, ident(RESUME)),
    decl(ERROR_PENDING, ident(IS_ERROR)),
    decl(OPERAND, undef()),
    decl(REJECT, lit(0)),
    decl(REJECTION, undef()),
    ...(border.make === undefined ? [] : [resumedToReturn(flattener.returns, border)]),
    {
      kind: "while",
      condition: { kind: "BooleanLiteral", value: true },
      body: [
        {
          kind: "try",
          tryBody: [
            {
              kind: "if",
              condition: { kind: "Binary", op: "strictNe", left: ident(ERROR_PENDING), right: lit(0) },
              then: [assign(ERROR_PENDING, lit(0)), { kind: "throw", expression: ident(VALUE) }],
            },
            // Every state ends in a jump, a suspension or a settlement.
            { kind: "while", label: DISPATCH_LABEL, condition: { kind: "BooleanLiteral", value: true }, body: [{ kind: "switch", discriminant: ident(STATE), clauses }] },
          ],
          catchClause: {
            variable: CAUGHT,
            body: [{ kind: "switch", discriminant: ident(STATE), clauses: routing }],
          },
        },
        {
          kind: "if",
          condition: { kind: "Binary", op: "strictNe", left: ident(REJECT), right: lit(0) },
          then: border.fail(sourcePlace(fn.loc)),
        },
      ],
    },
  ];

  const stepFn: IRFunctionDeclaration = {
    kind: "function",
    name: stepName,
    params: [FRAME, RESUME, IS_ERROR],
    body: stepBody,
    loc: fn.loc,
  };

  const params = new Set(inputs);
  const ctorBody: TopLevelStmt[] = [
    ...(thisDecl !== null ? [thisDecl] : []),
    decl(FRAME, call(NATIVE_TS_ASYNC_INTRINSICS.allocFrame, [lit(FIRST_VAR_SLOT + vars.length)])),
    frameStore(SLOT_STATE, lit(0)),
    frameStore(SLOT_FLAGS, lit(0)),
    frameStore(SLOT_RESULT, undef()),
    frameStore(SLOT_ERROR, undef()),
    frameStore(SLOT_WAITERS, { kind: "NullLiteral" }),
    frameStore(SLOT_STEP, ident(stepName)),
    frameStore(SLOT_HANDLED, lit(0)),
    ...vars.map((name) => frameStore(
      slotOf.get(name)!,
      params.has(name) ? ident(name) : name === ENV_LOCAL ? ident(ENV) : undef(),
    )),
    ...(border.make === undefined || startsAtCall(body) ? [exprStmt(call(stepName, [ident(FRAME), undef(), lit(0)]))] : []),
    { kind: "return", value: border.make === undefined ? ident(FRAME) : call(border.make, [ident(FRAME)]) },
  ];

  const ctor: IRFunctionDeclaration = {
    kind: "function",
    name: fn.name,
    params: fn.params,
    paramTypes: fn.paramTypes,
    ...(fn.bindsThis === true ? { bindsThis: true } : {}),
    ...(fn.restIndex !== undefined ? { restIndex: fn.restIndex } : {}),
    body: ctorBody,
    loc: fn.loc,
  };

  return [stepFn, ctor];
}

// ── Pass entry ───────────────────────────────────────────────────────────────

function transformStatement(stmt: TopLevelStmt): TopLevelStmt[] {
  switch (stmt.kind) {
    case "function": {
      const transformed: IRFunctionDeclaration = { ...stmt, body: lowerAsyncPass(stmt.body) };
      return transformed.isAsync ? transformAsyncFn(transformed) : [transformed];
    }
    case "if":
      return [{ ...stmt, then: lowerAsyncPass(stmt.then), else: stmt.else ? lowerAsyncPass(stmt.else) : undefined }];
    case "while":
    case "doWhile":
    case "forIn":
    case "forOf":
      return [{ ...stmt, body: lowerAsyncPass(stmt.body) }];
    case "for":
      return [{ ...stmt, init: lowerAsyncPass(stmt.init), body: lowerAsyncPass(stmt.body) }];
    case "switch":
      return [{ ...stmt, clauses: stmt.clauses.map((clause) => ({ ...clause, body: lowerAsyncPass(clause.body) })) }];
    case "try":
      return [{
        ...stmt,
        tryBody: lowerAsyncPass(stmt.tryBody),
        catchClause: stmt.catchClause ? { ...stmt.catchClause, body: lowerAsyncPass(stmt.catchClause.body) } : undefined,
        finallyBlock: stmt.finallyBlock ? lowerAsyncPass(stmt.finallyBlock) : undefined,
      }];
    default:
      return [stmt];
  }
}

export function lowerAsyncPass(statements: TopLevelStmt[]): TopLevelStmt[] {
  return statements.flatMap(transformStatement);
}

/** True when the statements declare an async function at any depth: one that uses the promise queue. */
export function declaresAsyncFunction(statements: readonly TopLevelStmt[]): boolean {
  return statements.some((stmt) =>
    stmtContains(stmt, (inner) => inner.kind === "function" && ((inner.isAsync === true && inner.generator !== "sync") || declaresAsyncFunction(inner.body))));
}
