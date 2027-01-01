/**
 * A type whose keys are not fields, as the `Storage` of the web: what it keeps is reached by its methods alone. Its declaration says so with the tag
 * `@entries`, and the text of the tag is what the program is told to write; the compiler knows no such type by name.
 */
import ts from "typescript";
import { objectStatic } from "./library-forms.ts";

/** The text of the `@entries` of the type of `value`, or null. */
function entriesOf(value: ts.Expression, checker: ts.TypeChecker): string | null {
  const tags = checker.getNonNullableType(checker.getTypeAtLocation(value)).symbol?.getJsDocTags(checker);
  const tag = tags?.find((one) => one.name === "entries");
  return tag === undefined ? null : ts.displayPartsToString(tag.text);
}

function refusal(value: ts.Expression, form: string, checker: ts.TypeChecker): string | null {
  const instead = entriesOf(value, checker);
  return instead === null ? null : `${form} não é suportado no ts-native: o que \`${value.getText()}\` guarda não são campos dele; ${instead}`;
}

/** Writing or erasing a key of it is told by its own refusal, not by the one of a field that is not declared. */
export const keepsEntries = (value: ts.Expression, checker: ts.TypeChecker): boolean => entriesOf(value, checker) !== null;

/** Why this member, which the type does not have, is not taken: `localStorage.theme`. */
export function refusedEntryMember(node: ts.PropertyAccessExpression, checker: ts.TypeChecker): string | null {
  return refusal(node.expression, `\`${node.getText()}\``, checker);
}

/** Why a form that takes the keys of the value as its fields is not taken, or null. */
export function refusedEntry(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isElementAccessExpression(node)) {
    const { argumentExpression: key, expression: from } = node;
    return ts.isStringLiteralLike(key) && checker.getPropertyOfType(checker.getTypeAtLocation(from), key.text) !== undefined ? null : refusal(from, `\`${node.getText()}\``, checker);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) return refusal(node.right, `\`${node.getText()}\``, checker);
  if (ts.isForInStatement(node)) return refusal(node.expression, `\`for (… in ${node.expression.getText()})\``, checker);
  if (ts.isSpreadAssignment(node)) return refusal(node.expression, `\`${node.getText()}\``, checker);
  if (!ts.isCallExpression(node) || objectStatic(node, checker) === null) return null;
  for (const given of node.arguments) {
    const why = refusal(given, `\`${node.getText()}\``, checker);
    if (why !== null) return why;
  }
  return null;
}
