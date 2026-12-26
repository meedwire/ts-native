/**
 * native:path feature orchestrator.
 *
 * Weaves `runtime/index.ts` (Node's path.posix) when a source imports
 * native:path. The default export is a plain object of the functions (with
 * `posix` pointing to itself); the named exports are the functions themselves.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativePathRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface PathBindings {
  imported: boolean;
}

function sourceImportsPath(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:path" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativePathFeature: FeatureModule<PathBindings, NativePathRuntimeCapabilities> = {
  id: "native:path",
  collectBindings(program: ts.Program): PathBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsPath(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativePath.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativePath.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativePathRuntimeCapabilities {
    return params.manifest.nativePath;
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
