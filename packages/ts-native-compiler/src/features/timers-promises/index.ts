/**
 * native:timers/promises feature orchestrator: weaves `runtime/index.ts`
 * (setTimeout / setImmediate as promises, scheduler) when a source or a
 * runtime imports the module.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeTimersPromisesRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface TimersPromisesBindings {
  imported: boolean;
}

function sourceImportsTimersPromises(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:timers/promises" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeTimersPromisesFeature: FeatureModule<TimersPromisesBindings, NativeTimersPromisesRuntimeCapabilities> = {
  id: "native:timers/promises",
  collectBindings(program: ts.Program): TimersPromisesBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsTimersPromises(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeTimersPromises.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeTimersPromises.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeTimersPromisesRuntimeCapabilities {
    return params.manifest.nativeTimersPromises;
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
