/**
 * native:url feature orchestrator.
 *
 * Weaves Node's url module (`runtime/index.ts`: url.parse/format/resolve, URL,
 * URLSearchParams, urlToHttpOptions) when a source — or a woven runtime —
 * imports native:url. The global `URL` and the runtimes that import only the two
 * classes get `runtime/whatwg.ts`, without Node's older half.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeUrlRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

const WHATWG = new Set(["__ntsc_url_URL", "__ntsc_url_URLSearchParams"]);

interface UrlBindings {
  imported: boolean;
}

function sourceImportsUrl(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:url" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeUrlFeature: FeatureModule<UrlBindings, NativeUrlRuntimeCapabilities> = {
  id: "native:url",
  collectBindings(program: ts.Program): UrlBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsUrl(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.imported) return;
    params.manifest.nativeUrl.used = true;
    params.manifest.nativeUrl.node = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeUrl.used = true;
    if ([...params.importedNames].some((name) => !WHATWG.has(name))) params.manifest.nativeUrl.node = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeUrlRuntimeCapabilities {
    return params.manifest.nativeUrl;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    return [{ entryPath: resolve(import.meta.dir, params.capabilities.node ? "runtime/index.ts" : "runtime/whatwg.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
