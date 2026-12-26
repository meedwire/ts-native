/**
 * Values that a scope has to give back when it ends, also when it throws. A feature says which expressions make them and
 * which scope owns each one; the lowering only places the calls.
 */
import type ts from "typescript";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";

export interface OwnershipPlan {
  /** Expression that makes a value -> the hidden local of its scope that owns it. */
  holds: ReadonlyMap<ts.Node, string>;
  /** Scope (a block, the expression of an arrow function, or a statement of a module) -> its hidden locals. */
  scopes: ReadonlyMap<ts.Node, readonly string[]>;
  /** Expressions whose value outlives every scope that can be named: the collector owns them. */
  escapes: ReadonlySet<ts.Node>;
  /** The program has a collector. Without one, what escapes lives until the program ends, like everything else in it. */
  collected: boolean;
}

/** Global functions that the plan calls. They exist whenever a plan does. */
const RELEASE = "__ntsc_native_object_release";
const RENEW = "__ntsc_native_object_renew";
const KEEP = "__ntsc_native_object_keep";
const COUNTED = "__ntsc_native_object_counted";
const GIVE_BACK = "__ntsc_native_object_give_back";

function call(name: string, args: IRNode[]): IRNode {
  return { kind: "Call", callee: { kind: "Identifier", name }, args };
}

/** `made`, now owned by `local`. What the local had, from an earlier turn of a loop, is given back after `made` exists. */
export function holdExpression(local: string, made: IRNode): IRNode {
  const target = { kind: "Identifier" as const, name: local };
  return { kind: "Assignment", op: "assign", target, value: call(RENEW, [{ ...target }, made]) };
}

/** `made`, which the collector gives back when nobody can reach it. */
export function keepExpression(made: IRNode): IRNode {
  return call(KEEP, [made, { kind: "Identifier", name: COUNTED }, { kind: "Identifier", name: GIVE_BACK }]);
}

/** `body` with its hidden locals, given back in the opposite order when it ends. */
export function ownershipScope(locals: readonly string[], body: TopLevelStmt[]): TopLevelStmt[] {
  return [
    ...locals.map((name): TopLevelStmt => ({ kind: "decl", name, initializer: { kind: "UndefinedLiteral" } })),
    {
      kind: "try",
      tryBody: body,
      catchClause: undefined,
      finallyBlock: [...locals].reverse().map((name): TopLevelStmt => ({ kind: "expr", ir: call(RELEASE, [{ kind: "Identifier", name }]) })),
    },
  ];
}
