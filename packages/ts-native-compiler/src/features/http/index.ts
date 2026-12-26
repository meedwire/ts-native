/**
 * native:http feature orchestrator.
 *
 * Weaves Node's http (`runtime/index.ts`) when a source imports native:http.
 * The runtime runs on the native:process event loop and its TCP layer, and
 * builds on native:events; those runtimes are woven through its imports.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeHttpRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface HttpBindings {
  imported: boolean;
}

function sourceImportsHttp(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:http" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeHttpFeature: FeatureModule<HttpBindings, NativeHttpRuntimeCapabilities> = {
  id: "native:http",
  collectBindings(program: ts.Program): HttpBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsHttp(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeHttp.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    // native:https builds on the raw Server/Agent/ClientRequest.
    if (params.importedNames.size > 0) params.manifest.nativeHttp.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeHttpRuntimeCapabilities {
    return params.manifest.nativeHttp;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
