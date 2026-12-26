/** The member access of the source that an IR member stands for. */
import ts from "typescript";
import type { IRMemberAccess, IRNode } from "../ir/nodes.ts";
import { sourceNodeOf } from "../ir/source-node.ts";
import { memberNameKey } from "../parser/private-name.ts";

export type AstMember = ts.PropertyAccessExpression | ts.ElementAccessExpression;

/**
 * The lexical environment records of parser/lower.ts: the closure's `_env`, a
 * function's `_env_local_N`, a block's `__env_block_N`, a loop header's
 * `__env_loop_N`.
 */
function isLexicalRecordName(name: string): boolean {
  return name === "_env" || name.startsWith("_env_local_") || name.startsWith("__env_block_") || name.startsWith("__env_loop_");
}

/**
 * A member that only reaches a variable through the records — `record.0`,
 * `record.outer.1`, `_env.this` — and so stands for an identifier of the source.
 */
export function isSyntheticMemberReceiver(node: IRMemberAccess): boolean {
  if (typeof node.property !== "string") return false;
  const slot = /^[0-9]+$/.test(node.property);
  const link = ["this", "super", "outer"].includes(node.property);
  if (!slot && !link) return false;
  const object = node.object;
  if (object.kind === "Identifier") return isLexicalRecordName(object.name);
  if (object.kind === "MemberAccess" && object.property === "outer") return isSyntheticMemberReceiver(object);
  return false;
}

/** The source node of an IR node, without the parentheses and assertions around it. */
export function sourceExpressionOf(node: IRNode): ts.Expression | null {
  const origin = sourceNodeOf(node.loc);
  if (origin === undefined || !ts.isExpression(origin)) return null;
  let source: ts.Expression = origin;
  while (ts.isNonNullExpression(source) || ts.isParenthesizedExpression(source) || ts.isAsExpression(source) ||
    ts.isSatisfiesExpression(source) || ts.isTypeAssertionExpression(source)) source = source.expression;
  return source;
}

/** Null when the lowering made the member up: an accessor's method, or a record that holds a variable. */
export function memberSourceOf(node: IRMemberAccess): AstMember | null {
  const source = sourceExpressionOf(node);
  if (source === null) return null;
  if (ts.isElementAccessExpression(source)) return source;
  if (!ts.isPropertyAccessExpression(source) || Boolean(node.computed)) return null;
  const name = typeof node.property === "string" ? node.property : node.property.kind === "StringLiteral" ? node.property.value : null;
  return name === memberNameKey(source.name) ? source : null;
}
