/**
 * native:buffer feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeBufferRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

export interface BufferBindings {
  hasNativeBuffer: boolean;
  importedNames: Set<string>;
}

function collectNativeBufferImports(program: ts.Program): BufferBindings {
  const bindings: BufferBindings = {
    hasNativeBuffer: false,
    importedNames: new Set<string>(),
  };
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      if (stmt.moduleSpecifier.text !== "native:buffer") continue;
      bindings.hasNativeBuffer = true;
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const entry of named.elements) {
        bindings.importedNames.add(entry.propertyName?.text ?? entry.name.text);
      }
    }
  }
  return bindings;
}

export const nativeBufferFeature: FeatureModule<
  BufferBindings,
  NativeBufferRuntimeCapabilities
> = {
  id: "native:buffer",
  collectBindings(program: ts.Program): BufferBindings {
    return collectNativeBufferImports(program);
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeBuffer.enabled = params.bindings.hasNativeBuffer;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeBuffer.enabled = true;
  },
  runtimeCapabilitiesFromManifest(params) {
    return params.manifest.nativeBuffer;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeBuffer && !params.capabilities.enabled) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
