/**
 * native:dgram feature orchestrator.
 *
 * Weaves `runtime/index.ts` (UDP sockets over the event loop of native:process)
 * only when a source imports native:dgram: a program that does not import it
 * pays nothing.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeDgramRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface DgramBindings {
  imported: boolean;
}

function sourceImportsDgram(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:dgram" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeDgramFeature: FeatureModule<DgramBindings, NativeDgramRuntimeCapabilities> = {
  id: "native:dgram",
  collectBindings(program: ts.Program): DgramBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsDgram(source)),
    };
  },
  androidPermissions: (bindings) => networkPermissions(bindings.imported),
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeDgram.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeDgram.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeDgramRuntimeCapabilities {
    return params.manifest.nativeDgram;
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
