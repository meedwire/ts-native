import ts from "typescript";

/**
 * The node's static type is `string` (undefined/null parts aside; never `any` or an open union), so an
 * iteration over it walks CODE POINTS: `for (ch of s)`, `[...s]`, `f(...s)`, `const [a, b] = s`, `new Set(s)`.
 * One predicate for the lowering and for the array runtime's capability scan.
 */
export function nodeIsStringIterable(checker: ts.TypeChecker | undefined, node: ts.Node): boolean {
  if (!checker || node.pos < 0) return false;
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
  return (type.getFlags() & ts.TypeFlags.StringLike) !== 0 ||
    (type.isUnion() && type.types.every((part) => (part.getFlags() & ts.TypeFlags.StringLike) !== 0));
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
