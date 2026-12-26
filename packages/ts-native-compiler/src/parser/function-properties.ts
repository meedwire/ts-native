/**
 * `f.name` and `f.length` of a function known by its name: a `function f`, or a `const` made with the function itself. They are constants of the
 * program. A function value has neither, so `strict/lib-members.ts` refuses the others (KNOWN_ISSUES 204).
 */
import ts from "typescript";

interface KnownFunction {
  readonly name: string;
  readonly parameters: readonly ts.ParameterDeclaration[];
}

/** The function itself, out of `( … )`, `as` and `satisfies`. */
function written(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) ? written(expression.expression) : expression;
}

/** The function that `expression` always names. */
function knownFunction(expression: ts.Expression, checker: ts.TypeChecker): KnownFunction | null {
  if (!ts.isIdentifier(expression)) return null;
  let symbol = checker.getSymbolAtLocation(expression);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  for (const declaration of symbol?.declarations ?? []) {
    if (declaration.getSourceFile().isDeclarationFile) return null;
    if (ts.isFunctionDeclaration(declaration) && declaration.body !== undefined && declaration.name !== undefined) return { name: declaration.name.text, parameters: declaration.parameters };
    if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name) || declaration.initializer === undefined) continue;
    if ((ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) continue;
    const made = written(declaration.initializer);
    if (ts.isFunctionExpression(made) || ts.isArrowFunction(made)) return { name: made.name?.text ?? declaration.name.text, parameters: made.parameters };
  }
  return null;
}

/** The value of `from.name` or `from.length`; null when it is another property, or the function is not known. */
export function functionProperty(from: ts.Expression, property: string, checker: ts.TypeChecker): string | number | null {
  const made = property === "name" || property === "length" ? knownFunction(from, checker) : null;
  if (made === null) return null;
  if (property === "name") return made.name;
  const taken = made.parameters.filter(({ name }) => !ts.isIdentifier(name) || name.text !== "this");
  const last = taken.findIndex((one) => one.initializer !== undefined || one.dotDotDotToken !== undefined);
  return last < 0 ? taken.length : last;
}
