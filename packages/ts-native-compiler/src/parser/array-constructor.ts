/**
 * `new Array<T>(...)` and `Array<T>(...)`. The language gives a list with holes when the only argument is a number: places that read as `undefined`
 * where the type says `T`. So a list of its elements is that literal, `new Array<T>(n).fill(v)` is one list with `v` in each place, and anything
 * else does not compile.
 */
import ts from "typescript";

export type ArrayMade =
  | { readonly kind: "list"; readonly elements: readonly ts.Expression[] }
  | { readonly kind: "filled"; readonly length: ts.Expression; readonly value: ts.Expression }
  | { readonly kind: "holes" };

type MakesArray = ts.NewExpression | ts.CallExpression;

function isArrayMade(node: ts.Expression, checker: ts.TypeChecker): node is MakesArray {
  if (!(ts.isNewExpression(node) || ts.isCallExpression(node)) || !ts.isIdentifier(node.expression) || node.expression.text !== "Array") return false;
  const declaration = checker.getSymbolAtLocation(node.expression)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().hasNoDefaultLib;
}

function withoutParentheses(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? withoutParentheses(node.expression) : node;
}

/** The call of `new Array<T>(n).fill(v)`, given the `new Array<T>(n)`. */
function fillOf(made: ts.Expression): ts.CallExpression | null {
  let at = made;
  while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
  const member = at.parent;
  if (!ts.isPropertyAccessExpression(member) || member.expression !== at || member.name.text !== "fill" || member.questionDotToken !== undefined) return null;
  const call = member.parent;
  return ts.isCallExpression(call) && call.expression === member && call.arguments.length === 1 && !ts.isSpreadElement(call.arguments[0]!) ? call : null;
}

/** Whether a value of this type is never a number, the one argument that is a length and not an element. */
function isNeverNumber(type: ts.Type): boolean {
  if (type.isUnion()) return type.types.every(isNeverNumber);
  return (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NumberLike | ts.TypeFlags.TypeParameter)) === 0;
}

/** What `node` makes, when it is an array made by its constructor. The `new Array<T>(n)` inside a `filled` is of that one. */
export function arrayMade(node: ts.Node, checker: ts.TypeChecker): ArrayMade | null {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return null;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "fill") {
    const made = withoutParentheses(node.expression.expression);
    if (!isArrayMade(made, checker) || fillOf(made) !== node) return null;
    const length = made.arguments?.length === 1 ? made.arguments[0]! : null;
    return length === null || (checker.getTypeAtLocation(length).flags & ts.TypeFlags.NumberLike) === 0 ? null : { kind: "filled", length, value: node.arguments[0]! };
  }
  if (!isArrayMade(node, checker)) return null;
  const elements = node.arguments ?? [];
  if (elements.some(ts.isSpreadElement)) return { kind: "holes" };
  if (elements.length !== 1 || isNeverNumber(checker.getTypeAtLocation(elements[0]!))) return { kind: "list", elements };
  const filled = fillOf(node);
  return filled !== null && arrayMade(filled, checker)?.kind === "filled" ? null : { kind: "holes" };
}
