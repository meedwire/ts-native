/**
 * `get` and `set` of an object literal. Unlike those of a class, their objects are often used through a type that has a
 * field of that name (`const p: Point = { get x() { … } }`), so a read is by the name, and the runtime finds the pair of
 * slots (features/objects/runtime/accessors.ts). Only where the object is that literal for sure is the function called directly.
 */
import ts from "typescript";

export function isLiteralAccessor(node: ts.Node): boolean {
  return ts.isAccessor(node) && ts.isObjectLiteralExpression(node.parent);
}

/** A source of the program writes one. */
export function writesLiteralAccessor(source: ts.SourceFile): boolean {
  const visit = (node: ts.Node): boolean => isLiteralAccessor(node) || ts.forEachChild(node, visit) === true;
  return visit(source);
}

/** Whether `receiver` names a constant made by the literal of `accessor`, with no type that another object could take. */
export function isMadeByLiteralOf(receiver: ts.Expression, accessor: ts.Node, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(receiver)) return false;
  const declaration = checker.getSymbolAtLocation(receiver)?.valueDeclaration;
  if (declaration === undefined || !ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return false;
  if ((ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) === 0) return false;
  let made = declaration.initializer;
  while (ts.isParenthesizedExpression(made) || ts.isAsExpression(made) || ts.isSatisfiesExpression(made)) made = made.expression;
  return made === accessor.parent;
}
