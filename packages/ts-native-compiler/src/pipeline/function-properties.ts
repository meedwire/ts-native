/**
 * `Stack.Screen = StackScreen` at the top of a module, `Stack` a function of the program: when nothing else names it nobody can read the
 * property, and the statement alone would hold both sides, and all they call, in the binary (KNOWN_ISSUES §658). The value is a name, of a function or
 * of a constant: reading it does nothing else.
 */
import type { TopLevelStmt } from "../ir/nodes.ts";

/** The function that gets the property, or nothing when the statement is something else. */
function ownerOf(stmt: TopLevelStmt, functions: ReadonlySet<string>): string | undefined {
  if (stmt.kind !== "expr" || stmt.ir.kind !== "Assignment" || stmt.ir.op !== "assign") return undefined;
  const { target, value } = stmt.ir;
  if (target.kind !== "MemberAccess" || target.computed || target.object.kind !== "Identifier" || value.kind !== "Identifier") return undefined;
  return functions.has(target.object.name) ? target.object.name : undefined;
}
/** Takes out of `left` every name that is written anywhere in `value`: any text counts, so what a node calls its field does not matter. */
function named(value: unknown, left: Set<string>): void {
  if (typeof value === "string") { left.delete(value); return; }
  if (value === null || typeof value !== "object" || left.size === 0) return;
  if (Array.isArray(value)) { for (const item of value) named(item, left); return; }
  const node = value as Record<string, unknown>;
  for (const key in node) if (key !== "loc") named(node[key], left);
}

export function stripUnreadFunctionProperties(statements: TopLevelStmt[]): TopLevelStmt[] {
  const functions = new Set(statements.flatMap((stmt) => stmt.kind === "function" ? [stmt.name] : [])), left = new Set<string>();
  for (const stmt of statements) { const owner = ownerOf(stmt, functions); if (owner !== undefined) left.add(owner); }
  if (left.size === 0) return statements;
  for (const stmt of statements) {
    if (ownerOf(stmt, functions) !== undefined) continue;
    // A function is not a use of itself: what names it inside runs only if somebody else did.
    if (stmt.kind !== "function" || !left.has(stmt.name)) named(stmt, left);
  }
  // `Menu.Item = Item` that stays gives away `Item`, whose own properties (`Menu.Item.Label`) can then be read too.
  for (let before = -1; before !== left.size;) {
    before = left.size;
    for (const stmt of statements) {
      const owner = ownerOf(stmt, functions);
      if (owner !== undefined && !left.has(owner) && stmt.kind === "expr" && stmt.ir.kind === "Assignment") named(stmt.ir.value, left);
    }
  }
  return statements.filter((stmt) => { const owner = ownerOf(stmt, functions); return owner === undefined || !left.has(owner); });
}
