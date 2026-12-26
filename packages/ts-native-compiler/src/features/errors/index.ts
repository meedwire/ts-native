/**
 * native:errors feature orchestrator (internal).
 *
 * Weaves `runtime/index.ts`, the pieces of Node's internal/errors the runtimes
 * share, when another feature's runtime imports a `__ntsc_errors_*` name.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeErrorsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface ErrorsBindings {
  imported: boolean;
}

function sourceImportsErrors(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:errors" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeErrorsFeature: FeatureModule<ErrorsBindings, NativeErrorsRuntimeCapabilities> = {
  id: "native:errors",
  collectBindings(program: ts.Program): ErrorsBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsErrors(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeErrors.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeErrors.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeErrorsRuntimeCapabilities {
    return params.manifest.nativeErrors;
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
