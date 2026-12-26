import { buildJniExportName } from "./symbols.ts";
import ts from "typescript";

export interface NativeJniDecoratorMetadata {
  name: string;
  expressionText: string;
  argumentTexts: string[];
}

export type NativeJniMethodArgsMode = "implicit" | "explicit";

export interface NativeJniMethodMetadata {
  name: string;
  jvmName: string;
  isStatic: boolean;
  argsMode: NativeJniMethodArgsMode;
  exportName: string;
  decorators: NativeJniDecoratorMetadata[];
}

export interface NativeJniClassMetadata {
  sourceFile: string;
  name: string;
  fqcn: string;
  jvmClassName: string;
  isExported: boolean;
  decorators: NativeJniDecoratorMetadata[];
  methods: NativeJniMethodMetadata[];
}

export interface NativeJniLoweringVirtualSource {
  virtualPath: string;
  source: string;
}

export interface NativeJniIntegrationMetadata {
  rawJniExportNames: string[];
  decoratedClasses: NativeJniClassMetadata[];
  hasRawJniExports: boolean;
  hasDecoratorMetadata: boolean;
  loweringVirtualSources: NativeJniLoweringVirtualSource[];
}

interface NativeJniSyntaxImports {
  names: Set<string>;
  namespaces: Set<string>;
}

interface NativeJniDecoratorMatch {
  rootName: string;
  kind: "class" | "method";
  expressionText: string;
  argumentTexts: string[];
  callArguments: readonly ts.Expression[];
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return !!ts.getModifiers(node)?.some(
    (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
  );
}

function collectSyntaxNativeJniImports(
  sourceFile: ts.SourceFile,
): NativeJniSyntaxImports {
  const names = new Set<string>();
  const namespaces = new Set<string>();
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    if (stmt.moduleSpecifier.text !== "native:jni") continue;
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name) {
      names.add(clause.name.text);
    }
    const bindings = clause.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
      continue;
    }
    for (const element of bindings.elements) {
      if (element.isTypeOnly) continue;
      names.add(element.name.text);
    }
  }
  return { names, namespaces };
}

function getDecoratorExpressionRootIdentifier(
  node: ts.Expression,
): ts.Identifier | null {
  if (ts.isCallExpression(node)) {
    return getDecoratorExpressionRootIdentifier(node.expression);
  }
  if (ts.isParenthesizedExpression(node)) {
    return getDecoratorExpressionRootIdentifier(node.expression);
  }
  if (ts.isPropertyAccessExpression(node)) {
    return getDecoratorExpressionRootIdentifier(node.expression);
  }
  if (ts.isElementAccessExpression(node)) {
    return getDecoratorExpressionRootIdentifier(node.expression);
  }
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    return getDecoratorExpressionRootIdentifier(node.expression);
  }
  return ts.isIdentifier(node) ? node : null;
}

function declarationIsNativeJniImport(decl: ts.Declaration): boolean {
  if (ts.isImportSpecifier(decl)) {
    return (
      ts.isImportDeclaration(decl.parent.parent.parent) &&
      ts.isStringLiteral(decl.parent.parent.parent.moduleSpecifier) &&
      decl.parent.parent.parent.moduleSpecifier.text === "native:jni"
    );
  }
  if (ts.isNamespaceImport(decl)) {
    return (
      ts.isImportClause(decl.parent.parent) &&
      ts.isImportDeclaration(decl.parent.parent.parent) &&
      ts.isStringLiteral(decl.parent.parent.parent.moduleSpecifier) &&
      decl.parent.parent.parent.moduleSpecifier.text === "native:jni"
    );
  }
  if (ts.isImportClause(decl)) {
    return (
      ts.isImportDeclaration(decl.parent) &&
      ts.isStringLiteral(decl.parent.moduleSpecifier) &&
      decl.parent.moduleSpecifier.text === "native:jni"
    );
  }
  return false;
}

function symbolResolvesToNativeJni(
  identifier: ts.Identifier,
  checker?: ts.TypeChecker,
  syntaxImports?: NativeJniSyntaxImports,
): boolean {
  if (checker) {
    const symbol = checker.getSymbolAtLocation(identifier);
    if (symbol) {
      const stack = [symbol];
      const seen = new Set<ts.Symbol>();
      while (stack.length > 0) {
        const current = stack.pop()!;
        if (seen.has(current)) continue;
        seen.add(current);
        if (current.flags & ts.SymbolFlags.Alias) {
          const target = checker.getAliasedSymbol(current);
          if (target && !seen.has(target)) stack.push(target);
        }
        for (const decl of current.declarations ?? []) {
          if (declarationIsNativeJniImport(decl)) {
            return true;
          }
          if (ts.isExportSpecifier(decl)) {
            const target = checker.getSymbolAtLocation(
              decl.propertyName ?? decl.name,
            );
            if (target && !seen.has(target)) stack.push(target);
          }
        }
      }
    }
  }

  if (!syntaxImports) return false;
  if (syntaxImports.names.has(identifier.text)) return true;
  if (syntaxImports.namespaces.has(identifier.text)) return true;
  return false;
}

function collectPropertyAccessChain(node: ts.Expression): string[] | null {
  const parts: string[] = [];
  let current: ts.Expression = node;
  while (ts.isPropertyAccessExpression(current)) {
    parts.unshift(current.name.text);
    current = current.expression;
  }
  if (!ts.isIdentifier(current)) return null;
  parts.unshift(current.text);
  return parts;
}

function matchNativeJniDecorator(
  decorator: ts.Decorator,
  sourceFile: ts.SourceFile,
  checker?: ts.TypeChecker,
  syntaxImports?: NativeJniSyntaxImports,
): NativeJniDecoratorMatch | null {
  const expression = decorator.expression;
  const call = ts.isCallExpression(expression) ? expression : null;
  const target = call ? call.expression : expression;
  const rootIdentifier = getDecoratorExpressionRootIdentifier(target);
  if (
    !rootIdentifier ||
    !symbolResolvesToNativeJni(rootIdentifier, checker, syntaxImports)
  ) {
    return null;
  }

  const chain = collectPropertyAccessChain(target);
  if (!chain) return null;

  let kind: "class" | "method" | null = null;
  if (
    chain.length === 2 &&
    syntaxImports?.names.has(chain[0]!) &&
    (chain[1] === "class" || chain[1] === "method")
  ) {
    kind = chain[1];
  } else if (
    chain.length === 3 &&
    syntaxImports?.namespaces.has(chain[0]!) &&
    chain[1] === "jni" &&
    (chain[2] === "class" || chain[2] === "method")
  ) {
    kind = chain[2];
  }
  if (!kind) return null;

  return {
    rootName: rootIdentifier.text,
    kind,
    expressionText: expression.getText(sourceFile),
    argumentTexts: call ? call.arguments.map((arg) => arg.getText(sourceFile)) : [],
    callArguments: call ? [...call.arguments] : [],
  };
}

function collectMatchedNativeJniDecorators(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  checker?: ts.TypeChecker,
  syntaxImports?: NativeJniSyntaxImports,
): NativeJniDecoratorMatch[] {
  if (!ts.canHaveDecorators(node)) return [];
  const decorators = ts.getDecorators(node) ?? [];
  const matched: NativeJniDecoratorMatch[] = [];
  for (const decorator of decorators) {
    const next = matchNativeJniDecorator(
      decorator,
      sourceFile,
      checker,
      syntaxImports,
    );
    if (next) matched.push(next);
  }
  return matched;
}

function toDecoratorMetadata(
  match: NativeJniDecoratorMatch,
): NativeJniDecoratorMetadata {
  return {
    name: match.rootName,
    expressionText: match.expressionText,
    argumentTexts: [...match.argumentTexts],
  };
}

function parseJniClassFqcn(
  matches: readonly NativeJniDecoratorMatch[],
): { fqcn: string; decorators: NativeJniDecoratorMetadata[] } | null {
  const classDecorator = matches.find((entry) => entry.kind === "class");
  if (!classDecorator) return null;
  const first = classDecorator.callArguments[0];
  if (!first || !ts.isStringLiteral(first)) return null;
  const fqcn = first.text.trim();
  if (fqcn.length === 0) return null;
  return {
    fqcn,
    decorators: matches
      .filter((entry) => entry.kind === "class")
      .map(toDecoratorMetadata),
  };
}

function parseJniMethodArgsMode(
  matches: readonly NativeJniDecoratorMatch[],
): {
  argsMode: NativeJniMethodArgsMode;
  decorators: NativeJniDecoratorMetadata[];
} | null {
  const methodDecorator = matches.find((entry) => entry.kind === "method");
  if (!methodDecorator) return null;
  let argsMode: NativeJniMethodArgsMode = "implicit";
  const first = methodDecorator.callArguments[0];
  if (first) {
    if (!ts.isObjectLiteralExpression(first)) return null;
    for (const prop of first.properties) {
      if (!ts.isPropertyAssignment(prop)) return null;
      if (!ts.isIdentifier(prop.name) || prop.name.text !== "args") return null;
      if (!ts.isStringLiteral(prop.initializer)) return null;
      if (
        prop.initializer.text !== "implicit" &&
        prop.initializer.text !== "explicit"
      ) {
        return null;
      }
      argsMode = prop.initializer.text;
    }
  }
  return {
    argsMode,
    decorators: matches
      .filter((entry) => entry.kind === "method")
      .map(toDecoratorMetadata),
  };
}

function createNativeJniLoweringVirtualSource(
  metadata: NativeJniClassMetadata,
): NativeJniLoweringVirtualSource {
  const lines = [
    `/* [native:jni] lowering anchor for ${metadata.fqcn} */`,
    ...metadata.methods.map(
      (method) =>
        `/* ${method.exportName} -> ${metadata.name}.${method.isStatic ? "static" : "prototype"}.${method.name} (${method.argsMode}) */`,
    ),
    "",
  ];
  return {
    virtualPath:
      `${ts.sys.resolvePath(metadata.sourceFile)}.` +
      `${metadata.name}.__native_jni_lowering.ts`,
    source: lines.join("\n"),
  };
}

function collectRawJniExportNames(
  sourceFile: ts.SourceFile,
): string[] {
  const out: string[] = [];
  for (const stmt of sourceFile.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.name) continue;
    if (!hasExportModifier(stmt)) continue;
    if (!stmt.name.text.startsWith("Java_")) continue;
    out.push(stmt.name.text);
  }
  return out;
}

function collectDecoratedClasses(
  sourceFile: ts.SourceFile,
  checker?: ts.TypeChecker,
): NativeJniClassMetadata[] {
  const syntaxImports = collectSyntaxNativeJniImports(sourceFile);
  if (syntaxImports.names.size === 0 && syntaxImports.namespaces.size === 0 && !checker) {
    return [];
  }

  const classes: NativeJniClassMetadata[] = [];
  for (const stmt of sourceFile.statements) {
    if (!ts.isClassDeclaration(stmt)) continue;
    const classMatches = collectMatchedNativeJniDecorators(
      stmt,
      sourceFile,
      checker,
      syntaxImports,
    );
    const classDecorator = parseJniClassFqcn(classMatches);
    if (!classDecorator) continue;
    const methods: NativeJniMethodMetadata[] = [];
    const seenExportNames = new Set<string>();
    for (const member of stmt.members) {
      if (!ts.isMethodDeclaration(member) || !member.name) continue;
      if (!ts.isIdentifier(member.name)) continue;
      const matches = collectMatchedNativeJniDecorators(
        member,
        sourceFile,
        checker,
        syntaxImports,
      );
      const methodDecorator = parseJniMethodArgsMode(matches);
      if (!methodDecorator) continue;
      const exportName = buildJniExportName(
        classDecorator.fqcn,
        member.name.text,
      );
      if (seenExportNames.has(exportName)) {
        throw new Error(
          `[compile] [native:jni] duplicate JNI export ${exportName} em ${sourceFile.fileName}; overloads e pares static/instance com o mesmo nome ainda nao sao suportados`,
        );
      }
      seenExportNames.add(exportName);
      methods.push({
        name: member.name.text,
        jvmName: member.name.text,
        isStatic:
          !!ts
            .getModifiers(member)
            ?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword),
        argsMode: methodDecorator.argsMode,
        exportName,
        decorators: methodDecorator.decorators,
      });
    }
    classes.push({
      sourceFile: sourceFile.fileName,
      name: stmt.name?.text ?? "__anonymous_jni_class__",
      fqcn: classDecorator.fqcn,
      jvmClassName: classDecorator.fqcn.replaceAll(".", "/"),
      isExported: hasExportModifier(stmt),
      decorators: classDecorator.decorators,
      methods,
    });
  }
  return classes;
}

export function collectNativeJniIntegrationMetadata(params: {
  orderedSources: readonly ts.SourceFile[];
  checker?: ts.TypeChecker;
}): NativeJniIntegrationMetadata {
  const rawJniExportNames: string[] = [];
  const decoratedClasses: NativeJniClassMetadata[] = [];
  const loweringVirtualSources: NativeJniLoweringVirtualSource[] = [];

  for (const sourceFile of params.orderedSources) {
    if (sourceFile.isDeclarationFile) continue;
    rawJniExportNames.push(...collectRawJniExportNames(sourceFile));
    const classes = collectDecoratedClasses(sourceFile, params.checker);
    decoratedClasses.push(...classes);
    loweringVirtualSources.push(
      ...classes.map(createNativeJniLoweringVirtualSource),
    );
  }

  return {
    rawJniExportNames,
    decoratedClasses,
    hasRawJniExports: rawJniExportNames.length > 0,
    hasDecoratorMetadata: decoratedClasses.length > 0,
    loweringVirtualSources,
  };
}

export function collectNativeJniEntryMetadata(
  entryPath: string,
): NativeJniIntegrationMetadata {
  const source = ts.sys.readFile(entryPath);
  if (source === undefined) {
    return {
      rawJniExportNames: [],
      decoratedClasses: [],
      hasRawJniExports: false,
      hasDecoratorMetadata: false,
      loweringVirtualSources: [],
    };
  }
  const sourceFile = ts.createSourceFile(
    entryPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    entryPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  return collectNativeJniIntegrationMetadata({
    orderedSources: [sourceFile],
  });
}
