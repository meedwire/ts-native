/** The node of one operation between two values, for what rewrites `x op= y` into the operation and a store. */
import { NATIVE_POW_RUNTIME } from "../features/ts/catalog.ts";
import type { IRBinary, IRNode, SourceLoc } from "./nodes.ts";

/** A node of the operator, or the runtime call that `**` is. */
export function operationNode(op: IRBinary["op"], left: IRNode, right: IRNode, loc?: SourceLoc): IRNode {
  if (op !== "pow") return { kind: "Binary", op, left, right, loc };
  return { kind: "Call", callee: { kind: "Identifier", name: NATIVE_POW_RUNTIME, loc }, args: [left, right], loc };
}

/** The codes of `??=`, `||=` and `&&=` among those of `a[i] op= v` (`TYPED_ARRAY_UPDATE_OPS`). */
export const LOGICAL_NULLISH = 12, LOGICAL_OR = 13, LOGICAL_AND = 14;

export const isLogicalCode = (code: number): boolean => code === LOGICAL_NULLISH || code === LOGICAL_OR || code === LOGICAL_AND;

/** `read ??= / ||= / &&=`: `write` runs only when what was read decides so. */
export function logicalNode(code: number, read: IRNode, write: IRNode, loc?: SourceLoc): IRNode {
  if (code === LOGICAL_NULLISH) return { kind: "NullishCoalescing", left: read, right: write, loc };
  return { kind: "Binary", op: code === LOGICAL_OR ? "or" : "and", left: read, right: write, loc };
}
