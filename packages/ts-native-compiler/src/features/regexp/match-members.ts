/**
 * `index`, `indices` and `groups` of what `exec`, `match` and `matchAll` give: a list
 * carries no other property, so the lowering sends the read to the runtime,
 * which kept them with the list (`runtime/index.ts`, `runtime/groups.ts`).
 */
import ts from "typescript";

/** Kept only in a program that reads it. */
export const GROUPS = "groups";
const READERS = new Map([["index", "__ntsc_regexp_match_index"], ["indices", "__ntsc_regexp_match_indices"], [GROUPS, "__ntsc_regexp_match_groups"]]);
export const MATCH_TYPES: readonly string[] = ["RegExpExecArray", "RegExpMatchArray"];

function isOfMatch(declaration: ts.Declaration): boolean {
  // A file is the declaration of its `module.exports`, and has no parent.
  const { parent }: { parent?: ts.Node } = declaration;
  return parent !== undefined && ts.isInterfaceDeclaration(parent) && MATCH_TYPES.includes(parent.name.text) &&
    declaration.getSourceFile().hasNoDefaultLib;
}

/** The runtime function that reads `symbol` from a match, or null when it is a property of anything else. */
export function matchReader(symbol: ts.Symbol | undefined): string | null {
  const reader = READERS.get(symbol?.name ?? ""), declarations = symbol?.declarations ?? [];
  return reader !== undefined && declarations.length > 0 && declarations.every(isOfMatch) ? reader : null;
}

/** A property that some of the types of a union take from a match, and others do not. */
export function isPartlyOfMatch(symbol: ts.Symbol): boolean {
  const declarations = symbol.declarations ?? [];
  return declarations.some(isOfMatch) && !declarations.every(isOfMatch);
}

/** The property `key` of the value of `expression`, there or not (`a?.b`). */
export function memberOf(expression: ts.Node, key: string, checker: ts.TypeChecker): ts.Symbol | undefined {
  return checker.getPropertyOfType(checker.getApparentType(checker.getNonNullableType(checker.getTypeAtLocation(expression))), key);
}

/** The runtime function that `m.index` or `m["index"]` reads with, or null when it is not a read of a match. */
export function matchReaderAt(node: ts.PropertyAccessExpression | ts.ElementAccessExpression, checker: ts.TypeChecker, only?: string): string | null {
  const key = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : "";
  return READERS.has(key) && (only === undefined || key === only) ? matchReader(memberOf(node.expression, key, checker)) : null;
}
