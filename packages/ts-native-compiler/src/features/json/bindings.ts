/**
 * Native JSON binding discovery.
 */
import ts from "typescript";

export interface NativeJsonBindings {
  hasNativeJson: boolean;
  jsonNames: Set<string>;
  /** The local names of `jsonReader`. */
  readerNames: Set<string>;
}

export function collectNativeJsonBindings(
  sourceFile: ts.SourceFile,
): NativeJsonBindings {
  const bindings: NativeJsonBindings = {
    hasNativeJson: false,
    jsonNames: new Set<string>(),
    readerNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:json") return;
    bindings.hasNativeJson = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      if (exported === "jsonReader") bindings.readerNames.add(entry.name.text);
      if (exported !== "JSON") continue;
      bindings.jsonNames.add(entry.name.text);
    }
  });

  return bindings;
}

export function collectGlobalNativeJsonBindings(
  program: ts.Program,
): NativeJsonBindings {
  const result: NativeJsonBindings = {
    hasNativeJson: false,
    jsonNames: new Set<string>(),
    readerNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeJsonBindings(sf);
    if (!bindings.hasNativeJson) continue;
    result.hasNativeJson = true;
    for (const name of bindings.jsonNames) result.jsonNames.add(name);
    for (const name of bindings.readerNames) result.readerNames.add(name);
  }
  return result;
}
