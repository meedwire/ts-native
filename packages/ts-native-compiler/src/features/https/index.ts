/**
 * native:https feature orchestrator.
 *
 * Weaves `runtime/index.ts` (Agent over tls.connect, Server serving HTTP on
 * 'secureConnection', request/get with the https globalAgent) when a source
 * imports native:https; HTTP comes from native:http and TLS from native:tls.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeHttpsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface HttpsBindings {
  imported: boolean;
}

function sourceImportsHttps(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:https" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeHttpsFeature: FeatureModule<HttpsBindings, NativeHttpsRuntimeCapabilities> = {
  id: "native:https",
  collectBindings(program: ts.Program): HttpsBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsHttps(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeHttps.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeHttps.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeHttpsRuntimeCapabilities {
    return params.manifest.nativeHttps;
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
