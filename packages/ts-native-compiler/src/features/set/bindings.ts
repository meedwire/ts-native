/**
 * Native set binding discovery.
 */
import ts from "typescript";

export interface NativeSetBindings {
  hasNativeSet: boolean;
  setNames: Set<string>;
}

export function collectNativeSetBindings(
  sourceFile: ts.SourceFile,
): NativeSetBindings {
  const bindings: NativeSetBindings = {
    hasNativeSet: false,
    setNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:set") return;
    bindings.hasNativeSet = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      if (exported !== "Set") continue;
      bindings.setNames.add(entry.name.text);
    }
  });

  return bindings;
}

export function collectGlobalNativeSetBindings(
  program: ts.Program,
): NativeSetBindings {
  const result: NativeSetBindings = {
    hasNativeSet: false,
    setNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeSetBindings(sf);
    if (!bindings.hasNativeSet) continue;
    result.hasNativeSet = true;
    for (const name of bindings.setNames) result.setNames.add(name);
  }
  return result;
}
