/**
 * native:os feature orchestrator.
 *
 * Weaves `runtime/index.ts` (EOL, endianness, platform, type, arch, release,
 * hostname, tmpdir, homedir) when a source imports native:os; the system calls
 * come from `runtime/os-os.<platform>.ts`.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeOsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface OsBindings {
  imported: boolean;
}

function sourceImportsOs(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:os" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeOsFeature: FeatureModule<OsBindings, NativeOsRuntimeCapabilities> = {
  id: "native:os",
  collectBindings(program: ts.Program): OsBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsOs(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeOs.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeOs.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeOsRuntimeCapabilities {
    return params.manifest.nativeOs;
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
