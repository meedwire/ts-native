/**
 * Busca sintática de import por módulo, para passes que só procuram símbolos de um import.
 */
import ts from "typescript";

/**
 * Identificador só tem símbolo de import vindo de um import do PRÓPRIO arquivo; sem
 * import de `moduleName` no arquivo, nenhum identificador dele casa. Pular o arquivo
 * evita um `getSymbolAtLocation` por identificador sem mudar o resultado.
 */
export function sourceImportsModule(source: ts.SourceFile, moduleName: string): boolean {
  const inStatements = (statements: readonly ts.Statement[]): boolean => statements.some((statement) => {
    if (ts.isImportDeclaration(statement)) {
      return ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === moduleName;
    }
    if (!ts.isModuleDeclaration(statement)) return false;
    let body = statement.body;
    while (body && ts.isModuleDeclaration(body)) body = body.body;
    return body !== undefined && ts.isModuleBlock(body) && inStatements(body.statements);
  });
  return inStatements(source.statements);
}
