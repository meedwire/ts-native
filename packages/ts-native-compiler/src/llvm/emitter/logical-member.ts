/**
 * `a[k] ??= v`, `||=` and `&&=` where `a` or `k` does something: they are evaluated once, into the frame, and the
 * read and the write go through them.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRNode } from "../../ir/nodes.ts";
import { logicalNode } from "../../ir/operation.ts";
import type { EmitterContext, Symtab } from "./context.ts";
import { staging } from "./typed-element.ts";

export function emitLogicalMember(ctx: EmitterContext, node: Extract<IRNode, { kind: "Call" }>, symtab: Symtab): string {
  const [target, key, operator, value] = node.args as [IRNode, IRNode, IRNode, IRNode];
  const staged = staging(ctx, symtab);
  const object = staged.keep(target);
  // A name of the source (`a.x`) stays a field access; anything else is a key.
  const property = key.kind === "StringLiteral" ? key.value : staged.keep(key);
  const member = { kind: "MemberAccess" as const, object, property, computed: typeof property !== "string", loc: node.loc };
  const write: IRNode = { kind: "Assignment", op: "assign", target: member, value, loc: node.loc };
  return ctx.emitExpr(logicalNode(operator.kind === "Literal" ? operator.value : -1, member, write, node.loc), staged.symtab);
}
