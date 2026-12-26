/**
 * native:crypto: the hardware AES/GHASH/SHA-256 kernels (`import { crypto }`,
 * lowered to local assembly helpers, no runtime module) and Node's API
 * (createHash, createHmac, randomBytes...), whose `runtime/index.ts` is woven
 * only when a source imports any other name, the default or the namespace.
 */
import ts from "typescript";
import { resolve } from "path";
import { NATIVE_TS_CRYPTO_INTRINSICS } from "../ts/catalog.ts";
import { resolveNativeSingletonPass } from "../../optimizer/resolve-singleton-pass.ts";
import type { NativeCryptoRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface NativeCryptoBindings {
  /** Local names of the kernel singleton (`crypto`, or its rename). */
  names: Set<string>;
  /** Some source imports the Node API (anything but the kernel singleton). */
  nodeApi: boolean;
}

/** The import reaches the Node API: a default, a namespace or a named import other than `crypto`. */
function importsNodeApi(clause: ts.ImportClause | undefined): boolean {
  if (!clause || clause.isTypeOnly) return false;
  if (clause.name) return true;
  const named = clause.namedBindings;
  if (!named) return false;
  if (ts.isNamespaceImport(named)) return true;
  return named.elements.some((entry) => !entry.isTypeOnly && (entry.propertyName?.text ?? entry.name.text) !== "crypto");
}

export const nativeCryptoFeature: FeatureModule<NativeCryptoBindings, NativeCryptoRuntimeCapabilities> = {
  id: "native:crypto",
  importsLoweredBySymbol: ["crypto"],
  collectBindings(program: ts.Program): NativeCryptoBindings {
    const names = new Set<string>();
    let nodeApi = false;
    for (const source of program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      for (const stmt of source.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) ||
          stmt.moduleSpecifier.text !== "native:crypto") continue;
        if (importsNodeApi(stmt.importClause)) nodeApi = true;
        const named = stmt.importClause?.namedBindings;
        if (!named || !ts.isNamedImports(named)) continue;
        for (const entry of named.elements) {
          if ((entry.propertyName?.text ?? entry.name.text) === "crypto") names.add(entry.name.text);
        }
      }
    }
    return { names, nodeApi };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.nodeApi) params.manifest.nativeCrypto.nodeApi = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    for (const name of params.importedNames) {
      if (name !== "crypto") params.manifest.nativeCrypto.nodeApi = true;
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeCryptoRuntimeCapabilities {
    return params.manifest.nativeCrypto;
  },
  runtimeModules(params) {
    if (!params.capabilities.nodeApi) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return resolveNativeSingletonPass({ statements: params.statements, checker: params.checker, checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources, moduleName: "native:crypto", bindingName: "crypto",
      methods: NATIVE_TS_CRYPTO_INTRINSICS });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const name of bindings.names) namesToSkip.add(name);
  },
};
