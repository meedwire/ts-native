/**
 * native:querystring feature orchestrator.
 *
 * A source that imports native:querystring weaves `runtime/index.ts` (the
 * module, with `unescapeBuffer` over native:buffer); a runtime that imports
 * only the raw parse/stringify (native:url) weaves `runtime/core.ts`, which
 * has no Buffer.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeQuerystringRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface QuerystringBindings {
  imported: boolean;
}

function sourceImportsQuerystring(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:querystring" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeQuerystringFeature: FeatureModule<QuerystringBindings, NativeQuerystringRuntimeCapabilities> = {
  id: "native:querystring",
  collectBindings(program: ts.Program): QuerystringBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsQuerystring(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeQuerystring.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeQuerystring.core = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeQuerystringRuntimeCapabilities {
    return params.manifest.nativeQuerystring;
  },
  runtimeModules(params) {
    // index.ts imports core.ts: one entry weaves both.
    if (params.capabilities.used) return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.capabilities.core) return [{ entryPath: resolve(import.meta.dir, "runtime/core.ts") }];
    return [];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
