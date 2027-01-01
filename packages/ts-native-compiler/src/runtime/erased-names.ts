/**
 * The names of an import that are only types, written with the word `type` or not: they leave nothing in the program, and a module that gives nothing else
 * does not enter it, as in TypeScript without `verbatimModuleSyntax`. An `interface` never has a value; a class has one, and leaves the import
 * of a file that only writes it in types. A name that the file never mentions stays: the import is there for what its module does.
 */
import ts from "typescript";
import { sourceFileContainsJsx } from "../pipeline/tsx.ts";

type Use = "value" | "type" | "none";
const usesByFile = new WeakMap<ts.SourceFile, ReadonlyMap<string, Use>>();
/** What the JSX of a file calls without writing it. */
const JSX_CALLS = ["jsx", "jsxs", "Fragment", "reactive"];

function importedNames(source: ts.SourceFile): string[] {
  return source.statements.flatMap((one) => {
    const clause = ts.isImportDeclaration(one) ? one.importClause : undefined, bindings = clause?.namedBindings;
    const named = bindings === undefined ? [] : ts.isNamespaceImport(bindings) ? [bindings.name.text] : bindings.elements.map((element) => element.name.text);
    return clause?.name === undefined ? named : [clause.name.text, ...named];
  });
}

/** By name and not by symbol: a local with the name of an import counts as a use of it, and the import stays. */
function usesOf(source: ts.SourceFile): ReadonlyMap<string, Use> {
  const known = usesByFile.get(source);
  if (known !== undefined) return known;
  const uses = new Map<string, Use>(importedNames(source).map((name) => [name, "none"]));
  const visit = (node: ts.Node, inType: boolean): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier !== undefined || node.isTypeOnly || node.exportClause === undefined || !ts.isNamedExports(node.exportClause)) return;
      for (const one of node.exportClause.elements) if (!one.isTypeOnly && uses.has((one.propertyName ?? one.name).text)) uses.set((one.propertyName ?? one.name).text, "value");
      return;
    }
    // The text too: `symbolAddress("name")` takes the function of that name.
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && uses.has(node.text) && (!inType || uses.get(node.text) === "none")) uses.set(node.text, inType ? "type" : "value");
    const type = inType || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node) ||
      ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword;
    ts.forEachChild(node, (child) => visit(child, type));
  };
  if (uses.size > 0) visit(source, false);
  if (sourceFileContainsJsx(source)) for (const name of JSX_CALLS) if (uses.has(name)) uses.set(name, "value");
  usesByFile.set(source, uses);
  return uses;
}

/** Whether what NAME stands for exists only for the checker. One that was not found is not: who reads the import says so. */
function hasNoValue(name: ts.Identifier | ts.StringLiteral, checker: ts.TypeChecker): boolean {
  const symbol = checker.getSymbolAtLocation(name);
  if (symbol === undefined) return false;
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (target.flags & ts.SymbolFlags.Value) === 0 && (target.flags & ts.SymbolFlags.Type) !== 0;
}

/** NAME: what an import binds in its file. */
export function isErasedImport(name: ts.Identifier, checker: ts.TypeChecker): boolean {
  return usesOf(name.getSourceFile()).get(name.text) === "type" || hasNoValue(name, checker);
}

/** One of the names of `export { a, b as c } from "module"`. */
export function isErasedExport(one: ts.ExportSpecifier, checker: ts.TypeChecker): boolean {
  return ts.isIdentifier(one.name) && hasNoValue(one.name, checker);
}

/** The imports that a file only writes in types: a change in them changes the modules of the program, with the same `import`. */
export function namesOnlyInTypes(source: ts.SourceFile): string[] {
  return [...usesOf(source)].flatMap(([name, use]) => use === "type" ? [name] : []);
}
