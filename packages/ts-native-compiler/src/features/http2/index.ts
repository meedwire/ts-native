/**
 * native:http2 feature orchestrator.
 *
 * Weaves Node's http2 (`runtime/index.ts`) when a source imports
 * native:http2: sessions and streams over the HTTP/2 engine of
 * `runtime/core/` (frames, HPACK, the connection state machine), on
 * native:net's and native:tls's sockets; those runtimes come through its imports.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeHttp2RuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface Http2Bindings {
  imported: boolean;
}

function sourceImportsHttp2(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:http2" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeHttp2Feature: FeatureModule<Http2Bindings, NativeHttp2RuntimeCapabilities> = {
  id: "native:http2",
  collectBindings(program: ts.Program): Http2Bindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsHttp2(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeHttp2.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeHttp2.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeHttp2RuntimeCapabilities {
    return params.manifest.nativeHttp2;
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
