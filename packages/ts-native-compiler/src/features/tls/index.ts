/**
 * native:tls feature orchestrator.
 *
 * Weaves `runtime/index.ts` (TLSSocket over a net.Socket transport, Server over
 * net.Server, connect/createServer, checkServerIdentity) when a source imports
 * native:tls; the TLS 1.2 and 1.3 handshakes and records come from `runtime/core`,
 * written in TS without I/O. The default export is a plain object of the
 * functions and classes; the named exports are the same.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeTlsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface TlsBindings {
  imported: boolean;
}

function sourceImportsTls(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:tls" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeTlsFeature: FeatureModule<TlsBindings, NativeTlsRuntimeCapabilities> = {
  id: "native:tls",
  collectBindings(program: ts.Program): TlsBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsTls(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeTls.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeTls.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeTlsRuntimeCapabilities {
    return params.manifest.nativeTls;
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
