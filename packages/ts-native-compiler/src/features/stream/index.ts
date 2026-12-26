/**
 * native:stream feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeStreamRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

export interface StreamBindings {
  hasNativeStream: boolean;
  importedNames: Set<string>;
}

function collectNativeStreamImports(program: ts.Program): StreamBindings {
  const bindings: StreamBindings = {
    hasNativeStream: false,
    importedNames: new Set<string>(),
  };
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      if (stmt.moduleSpecifier.text !== "native:stream") continue;
      bindings.hasNativeStream = true;
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const entry of named.elements) {
        bindings.importedNames.add(entry.propertyName?.text ?? entry.name.text);
      }
    }
  }
  return bindings;
}

export const nativeStreamFeature: FeatureModule<
  StreamBindings,
  NativeStreamRuntimeCapabilities
> = {
  id: "native:stream",
  collectBindings(program: ts.Program): StreamBindings {
    return collectNativeStreamImports(program);
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeStream.enabled = params.bindings.hasNativeStream;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeStream.enabled = true;
  },
  runtimeCapabilitiesFromManifest(params) {
    return params.manifest.nativeStream;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeStream && !params.capabilities.enabled) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
