/**
 * Native test binding discovery.
 */
import ts from "typescript";

export interface NativeTestBindings {
  hasNativeTest: boolean;
  describeNames: Set<string>;
  itNames: Set<string>;
  expectNames: Set<string>;
}

export function collectNativeTestBindings(
  sourceFile: ts.SourceFile,
): NativeTestBindings {
  const bindings: NativeTestBindings = {
    hasNativeTest: false,
    describeNames: new Set<string>(),
    itNames: new Set<string>(),
    expectNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:test") return;
    bindings.hasNativeTest = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      const local = entry.name.text;
      if (exported === "describe") bindings.describeNames.add(local);
      if (exported === "it") bindings.itNames.add(local);
      if (exported === "expect") bindings.expectNames.add(local);
    }
  });

  return bindings;
}

export function collectGlobalNativeTestBindings(
  program: ts.Program,
): NativeTestBindings {
  const result: NativeTestBindings = {
    hasNativeTest: false,
    describeNames: new Set<string>(),
    itNames: new Set<string>(),
    expectNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeTestBindings(sf);
    if (!bindings.hasNativeTest) continue;
    result.hasNativeTest = true;
    for (const n of bindings.describeNames) result.describeNames.add(n);
    for (const n of bindings.itNames) result.itNames.add(n);
    for (const n of bindings.expectNames) result.expectNames.add(n);
  }
  return result;
}
