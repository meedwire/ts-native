/**
 * Native console feature orchestrator.
 */
import ts from "typescript";
import type { FeatureModule } from "../contracts.ts";

export interface NativeConsoleBindings {
  hasNativeConsole: boolean;
  consoleNames: Set<string>;
  consoleName: string | null;
}

function collectNativeConsoleImport(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:console") return;
    const bind = node.importClause?.namedBindings;
    if (!bind || !ts.isNamedImports(bind)) return;
    const entry = bind.elements.find(
      (e) =>
        (e.propertyName ? e.propertyName.getText(sourceFile) : e.name.getText(sourceFile)) ===
        "console",
    );
    if (entry) names.add(entry.name.getText(sourceFile));
  });
  return names;
}

export const nativeConsoleFeature: FeatureModule<NativeConsoleBindings, {}> = {
  id: "native:console",
  collectBindings(program: ts.Program): NativeConsoleBindings {
    const consoleNames = new Set<string>();
    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile) continue;
      for (const consoleName of collectNativeConsoleImport(sf)) {
        consoleNames.add(consoleName);
      }
    }
    const orderedNames = [...consoleNames].sort();
    return {
      hasNativeConsole: orderedNames.length > 0,
      consoleNames,
      consoleName: orderedNames[0] ?? null,
    };
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest() {
    return {};
  },
  runtimeModules() {
    return [];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
