/**
 * Lexical environments for closure conversion, with JavaScript's rules.
 *
 * A binding lives in the scope that declares it: a function (parameters, `var`,
 * top-level declarations of its body), a block (`let`/`const`/`class`/function
 * declarations), a `for (let ...)` header, a loop's iteration variable, a
 * `catch` variable. Bindings that a closure reads from another function are
 * CAPTURED: they live in an environment record, a heap object created when the
 * scope is entered — once per call for a function, once per entry for a block,
 * once per iteration for a loop. Every record has an `outer` slot pointing at
 * the record around it, so a closure reaches a binding any number of functions
 * out by following `outer` links from its own environment (`_env`).
 *
 * Bindings no closure captures stay plain locals. Every scope also lists those,
 * so an inner declaration shadows an outer captured one by name.
 *
 * A class member runs with a bound environment `{ this, super, outer }` built
 * at the call: `this`/`super` are bindings of that record (`#this`, `#super`)
 * and the class's surrounding scopes are reached through its `outer`.
 */
import type { IRMemberAccess, IRNode, TopLevelStmt } from "../ir/nodes.ts";

/** Key of the slot linking a record to the record around it. */
export const ENV_OUTER_SLOT = "outer";
/** Pseudo-bindings of a class member's bound environment. */
export const CLASS_THIS_BINDING = "#this";
export const CLASS_SUPER_BINDING = "#super";

export interface LexicalScope {
  /** Names declared directly here: the record slot when captured, null for a plain local. */
  bindings: Map<string, string | null>;
  /** How the owner function reaches this scope's record; null when nothing here is captured. */
  record: IRNode | null;
  /** The function that owns the scope: its records are locals of that function. */
  owner: number;
}

export interface LexicalState {
  /** Outermost first. */
  scopes: readonly LexicalScope[];
  /** The function being lowered (0 is the module's top-level code). */
  functionId: number;
  /**
   * How the current function reaches the records around its definition: `_env`
   * for a closure, `_env.outer` for a class member, null when there are none.
   */
  closureEnv: IRNode | null;
  /** Names of the function's own values that no binding of the source has (what is before a `?.`). Every scope of it shares the list. */
  temporaries: string[];
}

export const MODULE_FUNCTION_ID = 0;

export function moduleLexicalState(): LexicalState {
  return { scopes: [], functionId: MODULE_FUNCTION_ID, closureEnv: null, temporaries: [] };
}

/** Declares, once, the temporaries asked for so far; goes before the code that uses them. */
export function takeTemporaries(state: LexicalState): TopLevelStmt[] {
  return state.temporaries.splice(0).map((name) => ({ kind: "decl", name, initializer: { kind: "UndefinedLiteral" } }));
}

export type BindingResolution =
  | { kind: "captured"; access: IRMemberAccess }
  | { kind: "local" }
  | { kind: "free" };

function member(object: IRNode, property: string): IRMemberAccess {
  return { kind: "MemberAccess", object, property, computed: false };
}

/** Index of the first scope the current function owns (scopes before it are outside). */
function firstOwnedIndex(state: LexicalState): number {
  for (let index = 0; index < state.scopes.length; index++) {
    if (state.scopes[index]!.owner === state.functionId) return index;
  }
  return state.scopes.length;
}

/**
 * The expression that reaches the record of `state.scopes[index]`: the local
 * holding it when the current function owns it, otherwise the closure
 * environment followed by one `outer` per record in between.
 */
function recordAccess(state: LexicalState, index: number): IRNode {
  const scope = state.scopes[index]!;
  if (scope.owner === state.functionId) return scope.record!;
  let access = state.closureEnv;
  if (access === null) throw new Error("[lower] binding capturada sem ambiente de closure");
  for (let cursor = firstOwnedIndex(state) - 1; cursor >= 0; cursor--) {
    const candidate = state.scopes[cursor]!;
    if (candidate.record === null) continue;
    if (cursor === index) return access;
    access = member(access, ENV_OUTER_SLOT);
  }
  throw new Error("[lower] registro de ambiente fora da cadeia léxica");
}

/** Resolves a name innermost-first: a captured binding, a plain local, or a global/import. */
export function resolveBinding(state: LexicalState, name: string): BindingResolution {
  for (let index = state.scopes.length - 1; index >= 0; index--) {
    const scope = state.scopes[index]!;
    if (!scope.bindings.has(name)) continue;
    const slot = scope.bindings.get(name)!;
    if (slot === null) return { kind: "local" };
    return { kind: "captured", access: { ...member(recordAccess(state, index), slot), capturedBinding: name } };
  }
  return { kind: "free" };
}

/** The environment a closure created here gets: the innermost record around this point. */
export function innermostRecord(state: LexicalState): IRNode {
  for (let index = state.scopes.length - 1; index >= 0; index--) {
    const scope = state.scopes[index]!;
    if (scope.record === null) continue;
    if (scope.owner === state.functionId) return scope.record;
    return state.closureEnv ?? { kind: "NullLiteral" };
  }
  return { kind: "NullLiteral" };
}

export interface ScopeBinding {
  name: string;
  captured: boolean;
  /** Initial slot value of a captured binding (a parameter's value, a loop variable); undefined otherwise. */
  initial?: IRNode;
}

export interface EnteredScope {
  state: LexicalState;
  /** Creates the record (empty when nothing is captured): run it on entry, before the scope's code. */
  prologue: TopLevelStmt[];
  /** The record local, when the scope has one. */
  recordName: string | null;
}

/**
 * Enters a scope of the current function with these bindings. A record is
 * created only when some binding is captured; its `outer` is the innermost
 * record around the scope.
 */
export function enterScope(
  state: LexicalState,
  bindings: readonly ScopeBinding[],
  recordName: () => string,
): EnteredScope {
  const captured = bindings.filter((binding) => binding.captured);
  const slots = new Map<string, string | null>();
  for (const binding of bindings) slots.set(binding.name, null);
  if (captured.length === 0) {
    return {
      state: { ...state, scopes: [...state.scopes, { bindings: slots, record: null, owner: state.functionId }] },
      prologue: [],
      recordName: null,
    };
  }
  const name = recordName();
  const properties: Array<{ key: string; value: IRNode }> = [];
  captured.forEach((binding, index) => {
    const key = String(index);
    slots.set(binding.name, key);
    properties.push({ key, value: binding.initial ?? { kind: "UndefinedLiteral" } });
  });
  properties.push({ key: ENV_OUTER_SLOT, value: innermostRecord(state) });
  return {
    state: {
      ...state,
      scopes: [...state.scopes, { bindings: slots, record: { kind: "Identifier", name }, owner: state.functionId }],
    },
    prologue: [{ kind: "decl", name, initializer: { kind: "ObjectLiteral", properties } }],
    recordName: name,
  };
}

/**
 * Enters the body of a new function. `closureEnv` says how it reaches the
 * records around it (`_env`, or null when it has none); a class member gets
 * its bound `{ this, super, outer }` record first.
 */
export function enterFunction(state: LexicalState, functionId: number, classMember: boolean): LexicalState {
  const hasOuterRecords = state.scopes.some((scope) => scope.record !== null);
  const env: IRNode = { kind: "Identifier", name: "_env" };
  if (!classMember) {
    return { scopes: state.scopes, functionId, closureEnv: hasOuterRecords ? env : null, temporaries: [] };
  }
  const bound: LexicalScope = {
    bindings: new Map<string, string | null>([[CLASS_THIS_BINDING, "this"], [CLASS_SUPER_BINDING, "super"]]),
    record: env,
    owner: functionId,
  };
  return { scopes: [...state.scopes, bound], functionId, closureEnv: member(env, ENV_OUTER_SLOT), temporaries: [] };
}

/**
 * `for (let i ...)` with a captured header binding: the record is copied at the
 * end of every iteration, before the update, so each iteration's closures keep
 * their own `i` and the update changes the next one.
 */
export function copyRecordExpression(recordName: string, slotCount: number): IRNode {
  const record: IRNode = { kind: "Identifier", name: recordName };
  const properties: Array<{ key: string; value: IRNode }> = [];
  for (let index = 0; index < slotCount; index++) {
    properties.push({ key: String(index), value: member(record, String(index)) });
  }
  properties.push({ key: ENV_OUTER_SLOT, value: member(record, ENV_OUTER_SLOT) });
  return {
    kind: "Assignment",
    op: "assign",
    target: { kind: "Identifier", name: recordName },
    value: { kind: "ObjectLiteral", properties },
  };
}
