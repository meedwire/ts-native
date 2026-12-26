/**
 * A C function declared `=> utf8` may answer with no text (NULL), and the types say `string`: the `null` went into the program and it
 * fell at the first use. A call that does not look for `null` now throws there; one that does gets the `null`, as with `=> utf8 | null`.
 */
import ts from "typescript";
import { answersText, foreignSignature } from "../features/ffi/foreign-call.ts";

function outside(node: ts.Expression): ts.Expression {
  let at: ts.Expression = node;
  while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
  return at;
}

const COMPARES: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
]);
const CHOOSES: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken]);

function isNothing(node: ts.Expression): boolean {
  return node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined");
}

/** `value` is asked whether it is there: compared with `null`, `??`, `?.`, or used as a condition. */
function isAsked(value: ts.Expression): boolean {
  const node = outside(value), { parent } = node;
  if (ts.isBinaryExpression(parent)) {
    if (COMPARES.has(parent.operatorToken.kind)) return isNothing(parent.left) || isNothing(parent.right);
    return parent.left === node && CHOOSES.has(parent.operatorToken.kind);
  }
  if (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) return parent.expression === node && parent.questionDotToken !== undefined;
  if (ts.isConditionalExpression(parent)) return parent.condition === node;
  if (ts.isIfStatement(parent) || ts.isWhileStatement(parent)) return parent.expression === node;
  return ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken;
}

function admitsNull(type: ts.Type | undefined): boolean {
  return type !== undefined && type.isUnion() && type.types.some((part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0);
}

/** The call, or the binding that keeps its value, looks for `null`. */
function looksForNull(call: ts.CallExpression, checker: ts.TypeChecker): boolean {
  const node = outside(call), { parent } = node;
  if (ts.isExpressionStatement(parent) || ts.isVoidExpression(parent) || isAsked(node)) return true;
  if ((ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)) && admitsNull(checker.getTypeAtLocation(parent.type))) return true;
  if (admitsNull(checker.getContextualType(call))) return true;
  if (!ts.isVariableDeclaration(parent) || !ts.isIdentifier(parent.name)) return false;
  const symbol = checker.getSymbolAtLocation(parent.name), { text } = parent.name;
  const visit = (at: ts.Node): boolean =>
    ts.isIdentifier(at) && at.text === text ? isAsked(at) && checker.getSymbolAtLocation(at) === symbol : ts.forEachChild(at, visit) === true;
  return visit(call.getSourceFile());
}

/** The name of the C text function that `call` calls when no one looks for a `null` in its answer, or null. */
export function foreignTextNeeded(call: ts.CallExpression, checker: ts.TypeChecker): string | null {
  if (!ts.isIdentifier(call.expression) && !ts.isPropertyAccessExpression(call.expression)) return null;
  const signature = foreignSignature(call, checker);
  if (signature === null || !answersText(signature, checker) || looksForNull(call, checker)) return null;
  return call.expression.getText();
}
