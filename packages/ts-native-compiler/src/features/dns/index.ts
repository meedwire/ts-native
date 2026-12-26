/**
 * native:dns feature orchestrator.
 *
 * Weaves `runtime/index.ts` (Node's dns.lookup over getaddrinfo, promises.lookup,
 * the result order and the getaddrinfo flags) when a source (or a runtime,
 * native:net) imports native:dns.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeDnsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface DnsBindings {
  imported: boolean;
}

function sourceImportsDns(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:dns" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeDnsFeature: FeatureModule<DnsBindings, NativeDnsRuntimeCapabilities> = {
  id: "native:dns",
  collectBindings(program: ts.Program): DnsBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsDns(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeDns.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeDns.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeDnsRuntimeCapabilities {
    return params.manifest.nativeDns;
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
