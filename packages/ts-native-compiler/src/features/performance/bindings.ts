/**
 * Native performance binding discovery.
 */
import ts from "typescript";

export interface NativePerformanceBindings {
  hasNativePerformance: boolean;
  performanceNames: Set<string>;
  performanceObserverNames: Set<string>;
}

export function collectNativePerformanceBindings(
  sourceFile: ts.SourceFile,
): NativePerformanceBindings {
  const bindings: NativePerformanceBindings = {
    hasNativePerformance: false,
    performanceNames: new Set<string>(),
    performanceObserverNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:performance") return;
    bindings.hasNativePerformance = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      const local = entry.name.text;
      if (exported === "performance") bindings.performanceNames.add(local);
      if (exported === "PerformanceObserver") {
        bindings.performanceObserverNames.add(local);
      }
    }
  });

  return bindings;
}

export function collectGlobalNativePerformanceBindings(
  program: ts.Program,
): NativePerformanceBindings {
  const result: NativePerformanceBindings = {
    hasNativePerformance: false,
    performanceNames: new Set<string>(),
    performanceObserverNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativePerformanceBindings(sf);
    if (!bindings.hasNativePerformance) continue;
    result.hasNativePerformance = true;
    for (const n of bindings.performanceNames) result.performanceNames.add(n);
    for (const n of bindings.performanceObserverNames) {
      result.performanceObserverNames.add(n);
    }
  }
  return result;
}
