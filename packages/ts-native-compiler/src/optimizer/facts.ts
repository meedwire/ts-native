/** What the type of a variable says of its value for the whole program. */
import ts from "typescript";
import type { IRNode } from "../ir/nodes.ts";
import type { ExactLiteral, ExactLiteralOf } from "./types.ts";
import { sourceExpressionOf } from "./member-source.ts";

function literalOf(type: ts.Type, checker: ts.TypeChecker): ExactLiteral | undefined {
  if (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) return null;
  if (type.flags & ts.TypeFlags.BooleanLiteral) return checker.typeToString(type) === "true";
  if (type.isStringLiteral()) return type.value;
  // The literal type `0` is also the type of `-0`: it says no exact value.
  if (type.isNumberLiteral() && type.value !== 0) return type.value;
  return undefined;
}

/**
 * The value of a variable whose DECLARED type has only one (`const size = 5`). The type at a use does not serve: TypeScript
 * keeps a guard's narrowing across a call that writes the variable. Nor does a field's: a call writes it as well, and it reads
 * `undefined` until its initializer runs.
 */
export function exactLiterals(checkerOf: (source: ts.SourceFile) => ts.TypeChecker | undefined): ExactLiteralOf {
  const known = new Map<ts.Symbol, ExactLiteral | undefined>();
  return (node: IRNode): ExactLiteral | undefined => {
    if (node.kind !== "Identifier") return undefined;
    const source = sourceExpressionOf(node);
    if (source === null || !ts.isIdentifier(source) || source.text !== node.name) return undefined;
    const checker = checkerOf(source.getSourceFile()), named = checker?.getSymbolAtLocation(source);
    if (checker === undefined || named === undefined) return undefined;
    // An imported name is the variable of the other module.
    const symbol = (named.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(named) : named;
    if ((symbol.flags & ts.SymbolFlags.Variable) === 0) return undefined;
    if (!known.has(symbol)) known.set(symbol, literalOf(checker.getTypeOfSymbol(symbol), checker));
    return known.get(symbol);
  };
}
