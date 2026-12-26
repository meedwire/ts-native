import ts from "typescript";
import { typeIs } from "./type-is.ts";

export function typeIsString(type: ts.Type): boolean {
  return typeIs(type, (part) => (part.flags & ts.TypeFlags.StringLike) !== 0);
}

/**
 * The node's static type is `string` (undefined/null parts aside; never `any` or an open union), so an
 * iteration over it walks CODE POINTS: `for (ch of s)`, `[...s]`, `f(...s)`, `const [a, b] = s`, `new Set(s)`.
 * One predicate for the lowering and for the array runtime's capability scan.
 */
export function nodeIsStringIterable(checker: ts.TypeChecker | undefined, node: ts.Node): boolean {
  if (!checker || node.pos < 0) return false;
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
  return typeIsString(type);
}

/** The node may be a string or another thing (`string | string[]`): which one is only known at run time. */
export function nodeMayBeString(checker: ts.TypeChecker | undefined, node: ts.Node): boolean {
  if (!checker || node.pos < 0 || nodeIsStringIterable(checker, node)) return false;
  const type = checker.getTypeAtLocation(node), whole = checker.getNonNullableType(checker.getBaseConstraintOfType(type) ?? type);
  return whole.isUnion() && whole.types.some((part) => (part.getFlags() & ts.TypeFlags.StringLike) !== 0);
}

/** What `[a, b] = value` takes apart, when `node` is the pattern of such an assignment. */
export function assignedToPattern(node: ts.Node): ts.Expression | null {
  let pattern = node;
  while (ts.isParenthesizedExpression(pattern.parent)) pattern = pattern.parent;
  const { parent } = pattern;
  return ts.isBinaryExpression(parent) && parent.left === pattern && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken ? parent.right : null;
}

/**
 * `Set` names the built-in constructor (`native:set`'s class or the lib's global), resolved by symbol: a user
 * class or import that happens to be called `Set` is not it.
 */
export function isBuiltinSetConstructor(checker: ts.TypeChecker | undefined, expression: ts.Expression): boolean {
  if (!checker || !ts.isIdentifier(expression) || expression.pos < 0) return false;
  const symbol = checker.getSymbolAtLocation(expression);
  const resolved = symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
  const declaration = resolved?.declarations?.[0];
  return resolved?.name === "Set" && declaration !== undefined && declaration.getSourceFile().isDeclarationFile;
}
