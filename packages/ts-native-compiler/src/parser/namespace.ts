import ts from "typescript";

/** Whether a `namespace` is there at run time: one that only has types, or that is only declared, is not. */
export function namespaceHasValues(node: ts.ModuleDeclaration): boolean {
  if (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword) === true) return false;
  const body = node.body;
  if (body === undefined || ts.isIdentifier(body)) return false;
  if (ts.isModuleDeclaration(body)) return namespaceHasValues(body);
  return body.statements.some((statement) => !ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement) &&
    !(ts.isModuleDeclaration(statement) && !namespaceHasValues(statement)));
}
