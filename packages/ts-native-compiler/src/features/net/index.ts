/**
 * native:net feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeNetRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

export interface NetBindings {
  hasNativeNet: boolean;
  importedNames: Set<string>;
}

function collectNativeNetImports(program: ts.Program): NetBindings {
  const bindings: NetBindings = {
    hasNativeNet: false,
    importedNames: new Set<string>(),
  };
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      const moduleName = stmt.moduleSpecifier.text;
      if (moduleName !== "native:net") continue;
      // `import type { AddressInfo }` needs no runtime.
      if (stmt.importClause?.isTypeOnly) continue;
      bindings.hasNativeNet = true;
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const entry of named.elements) {
        bindings.importedNames.add(entry.propertyName?.text ?? entry.name.text);
      }
    }
  }
  return bindings;
}

export const nativeNetFeature: FeatureModule<
  NetBindings,
  NativeNetRuntimeCapabilities
> = {
  id: "native:net",
  collectBindings(program: ts.Program): NetBindings {
    return collectNativeNetImports(program);
  },
  androidPermissions: (bindings) => networkPermissions(bindings.hasNativeNet),
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeNet.enabled = params.bindings.hasNativeNet;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeNet.enabled = true;
  },
  runtimeCapabilitiesFromManifest(params) {
    return params.manifest.nativeNet;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeNet && !params.capabilities.enabled) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
