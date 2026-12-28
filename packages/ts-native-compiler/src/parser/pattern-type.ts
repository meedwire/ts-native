/** The type of what an assignment pattern takes apart, at any depth: `{ a: { "b-c": x } } = value` reads `value.a`. */

import ts from "typescript";

function outsideParentheses(node: ts.Node): ts.Node {
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  return node;
}

/** What `value` holds under this key or index, or undefined when its type does not say. */
function typeUnder(value: ts.Type, key: string, at: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  const whole = checker.getNonNullableType(value), property = checker.getPropertyOfType(whole, key);
  if (property !== undefined) return checker.getTypeOfSymbolAtLocation(property, at);
  return /^\d+$/.test(key) ? checker.getIndexTypeOfType(whole, ts.IndexKind.Number) : checker.getIndexTypeOfType(whole, ts.IndexKind.String);
}

/** The type of the part of an outer pattern that `node` receives, or undefined when `node` is not in a pattern. */
function typeOfPart(node: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  const { parent } = node;
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
    const { name } = parent, outer = assignmentPatternType(parent.parent, checker);
    if (outer === undefined) return undefined;
    if (ts.isComputedPropertyName(name)) {
      const key = checker.getTypeAtLocation(name.expression);
      return key.isStringLiteral() || key.isNumberLiteral() ? typeUnder(outer, String(key.value), node, checker) : undefined;
    }
    return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? typeUnder(outer, name.text, node, checker) : undefined;
  }
  if (!ts.isArrayLiteralExpression(parent)) return undefined;
  const outer = assignmentPatternType(parent, checker);
  return outer === undefined ? undefined : typeUnder(outer, String(parent.elements.findIndex((element) => element === node)), node, checker);
}

export function assignmentPatternType(pattern: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  if (pattern.pos < 0) return undefined;
  const node = outsideParentheses(pattern), { parent } = node;
  if (ts.isForOfStatement(parent) && parent.initializer === node) {
    return checker.getIndexTypeOfType(checker.getNonNullableType(checker.getTypeAtLocation(parent.expression)), ts.IndexKind.Number);
  }
  if (!ts.isBinaryExpression(parent) || parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return typeOfPart(node, checker);
  if (parent.left !== node) return undefined;
  // `{ a: { b } = fallback } = value`: the holder is `value.a`, and the type of `fallback` says nothing about it.
  return typeOfPart(parent, checker) ?? checker.getTypeAtLocation(parent.right);
}
