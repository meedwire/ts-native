import ts from "typescript";
import { ASYNC_DISPOSE_KEY, ASYNC_ITERATOR_KEY, DISPOSE_KEY, ITERATOR_KEY } from "../ir/private-key.ts";

/**
 * The text or number that `NAME` or `Names.member` always has, by the type it was declared with (`const`, `as const`, a member of an enumeration).
 * The type it has at that place is not enough: a function called since then may have changed a variable.
 */
export function constantValue(expression: ts.Expression, checker: ts.TypeChecker | undefined): string | number | undefined {
  if (checker === undefined || !ts.isEntityNameExpression(expression)) return undefined;
  let symbol = checker.getSymbolAtLocation(expression);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  if (symbol === undefined) return undefined;
  const type = checker.getTypeOfSymbol(symbol);
  return type.isStringLiteral() || type.isNumberLiteral() ? type.value : undefined;
}

const SYMBOL_KEYS: ReadonlyMap<string, string> = new Map([["iterator", ITERATOR_KEY], ["asyncIterator", ASYNC_ITERATOR_KEY], ["dispose", DISPOSE_KEY], ["asyncDispose", ASYNC_DISPOSE_KEY]]);

/** The key of a symbol of the language that the compiler knows (`Symbol.iterator`); null for anything else. */
export function symbolKey(expression: ts.Expression): string | null {
  if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression) || expression.expression.text !== "Symbol") return null;
  return SYMBOL_KEYS.get(expression.name.text) ?? null;
}

/** The text of a property name, or null when only the running program knows it. */
export function propertyKeyText(name: ts.PropertyName, checker: ts.TypeChecker | undefined): string | null {
  if (!ts.isComputedPropertyName(name)) return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : null;
  const { expression } = name;
  if (ts.isStringLiteralLike(expression) || ts.isNumericLiteral(expression)) return expression.text;
  return symbolKey(expression) ?? constantValue(expression, checker)?.toString() ?? null;
}
