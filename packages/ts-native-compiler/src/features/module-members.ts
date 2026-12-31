/**
 * What a file reads from the object of a `native:` module (`import fs from`, `import * as fs from`). When every use of it names a
 * member, the import brings only those, as `import { readFileSync } from` does.
 */
import ts from "typescript";

/** Whether an assignment, `++`, `delete` or a loop changes what `node` reaches: whoever else has the object sees it. */
function isWritten(node: ts.Node): boolean {
  for (let at = node, { parent } = node; parent !== undefined; at = parent, { parent } = parent) {
    if (ts.isBinaryExpression(parent)) return parent.left === at && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
    if (ts.isForInStatement(parent) || ts.isForOfStatement(parent)) return parent.initializer === at;
    if (ts.isDeleteExpression(parent)) return true;
    if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken;
    const isPath = ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent) && parent.expression === at || ts.isParenthesizedExpression(parent) ||
      ts.isNonNullExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent);
    // `[fs.x] = pair`, `({ x: fs.x } = pair)`.
    const isPattern = ts.isArrayLiteralExpression(parent) || ts.isObjectLiteralExpression(parent) || ts.isPropertyAssignment(parent) || ts.isSpreadElement(parent) || ts.isSpreadAssignment(parent);
    if (!isPath && !isPattern) return false;
  }
  return false;
}

/** The members `source` reads from the module object `local`; undefined when it goes whole to somewhere else, or is changed. */
function membersRead(source: ts.SourceFile, local: string): Set<string> | undefined {
  const names = new Set<string>();
  /** Whether everything under `node` that says `local` names a member. */
  const visit = (node: ts.Node): boolean => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return true;
    if (!ts.isIdentifier(node) || node.text !== local) return !(ts.forEachChild(node, (child) => !visit(child) || undefined) ?? false);
    const { parent } = node;
    if (ts.isPropertyAccessExpression(parent)) {
      if (parent.expression !== node) return true;
      names.add(parent.name.text);
      return !isWritten(node);
    }
    if (ts.isElementAccessExpression(parent) && parent.expression === node && ts.isStringLiteralLike(parent.argumentExpression)) {
      names.add(parent.argumentExpression.text);
      return !isWritten(node);
    }
    if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isObjectBindingPattern(parent.name)) {
      for (const { dotDotDotToken, propertyName, name } of parent.name.elements) {
        const key = propertyName ?? name;
        if (dotDotDotToken !== undefined || !ts.isIdentifier(key) && !ts.isStringLiteral(key)) return false;
        names.add(key.text);
      }
      return true;
    }
    // The name of a member or of a key is not the object.
    return (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) && parent.name === node;
  };
  return visit(source) ? names : undefined;
}

/** Whether the type of the default object says that each of `members` is the export of the same name (`readFileSync: typeof readFileSync`). */
function areExports(name: ts.Identifier, module: ts.Expression, members: ReadonlySet<string>, checker: ts.TypeChecker): boolean {
  const type = checker.getTypeAtLocation(name), from = checker.getSymbolAtLocation(module);
  const exported = new Set(from === undefined ? [] : checker.getExportsOfModule(from).map((one) => one.name));
  return [...members].every((member) => {
    const declared = type.getProperty(member)?.valueDeclaration;
    const said = declared !== undefined && ts.isPropertySignature(declared) ? declared.type : undefined;
    return exported.has(member) && said !== undefined && ts.isTypeQueryNode(said) && ts.isIdentifier(said.exprName) && said.exprName.text === member;
  });
}

/** The members that the program takes of what `import local from "native:x"` or `import * as local from "native:x"` binds; undefined for the whole object. */
export type MembersOf = (local: ts.Identifier) => ReadonlySet<string> | undefined;
/** For a program that changes while it runs: the next version of a file may read another member. */
export const wholeModuleObjects: MembersOf = () => undefined;

/** One object serves every file: it has what any of them reads, and what one writes in it the others see. */
export function moduleMembersOf(program: ts.Program): MembersOf {
  const checker = program.getTypeChecker(), known = new Map<string, ReadonlySet<string> | undefined>();
  const taken = (module: string, isDefault: boolean): ReadonlySet<string> | undefined => {
    const members = new Set<string>();
    /** Whether `local`, when there is one, is only read by member. */
    const isRead = (local: ts.Identifier | undefined, from: ts.Expression): boolean => {
      if (local === undefined) return true;
      const read = membersRead(local.getSourceFile(), local.text);
      for (const name of read ?? []) members.add(name);
      return read !== undefined && (isDefault ? areExports(local, from, read, checker) : !read.has("default"));
    };
    for (const source of program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      for (const stmt of source.statements) {
        if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt) || stmt.moduleSpecifier === undefined || !ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== module) continue;
        if (ts.isExportDeclaration(stmt)) {
          const shown = stmt.exportClause, passes = shown !== undefined && (ts.isNamespaceExport(shown) || shown.elements.some((one) => (one.propertyName ?? one.name).text === "default"));
          if (isDefault && !stmt.isTypeOnly && passes) return undefined;
          continue;
        }
        const { isTypeOnly = false, name, namedBindings } = stmt.importClause ?? {};
        if (isTypeOnly) continue;
        const space = namedBindings !== undefined && ts.isNamespaceImport(namedBindings) ? namedBindings.name : undefined;
        if (!isRead(isDefault ? name : space, stmt.moduleSpecifier)) return undefined;
        // The default object by another way in.
        if (isDefault && (space !== undefined && (membersRead(source, space.text)?.has("default") ?? true) ||
          namedBindings !== undefined && ts.isNamedImports(namedBindings) && namedBindings.elements.some((one) => one.propertyName?.text === "default"))) return undefined;
      }
    }
    return members;
  };
  return (local) => {
    const isDefault = ts.isImportClause(local.parent), stmt = ts.findAncestor(local, ts.isImportDeclaration);
    const module = stmt !== undefined && ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : "", key = `${isDefault} ${module}`;
    if (!known.has(key)) known.set(key, taken(module, isDefault));
    return known.get(key);
  };
}
