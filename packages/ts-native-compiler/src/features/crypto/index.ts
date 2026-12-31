/**
 * native:crypto: the hardware AES/GHASH/SHA-256 kernels (`import { crypto }`,
 * lowered to local assembly helpers, no runtime module) and Node's API
 * (createHash, createHmac, randomBytes...), whose `runtime/index.ts` is woven
 * only when a source imports any other name, the default or the namespace.
 * `scryptSync` and the default object, which refers to every name, have entries
 * of their own: a program that does not import them does not carry them.
 */
import ts from "typescript";
import { resolve } from "path";
import { NATIVE_TS_CRYPTO_INTRINSICS } from "../ts/catalog.ts";
import { resolveNativeSingletonPass } from "../../optimizer/resolve-singleton-pass.ts";
import type { NativeCryptoRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import type { MembersOf } from "../module-members.ts";

interface NativeCryptoBindings {
  /** Local names of the kernel singleton (`crypto`, or its rename). */
  names: Set<string>;
  /** What the sources import of the Node API (anything but the kernel singleton). */
  used: NativeCryptoRuntimeCapabilities;
}

/** What the import reaches of the Node API; a namespace reaches all of it. */
function importedNames(clause: ts.ImportClause | undefined, membersOf: MembersOf): string[] {
  if (!clause || clause.isTypeOnly) return [];
  const names = clause.name ? [...membersOf(clause.name) ?? ["default"]] : [];
  const named = clause.namedBindings;
  if (!named) return names;
  if (ts.isNamespaceImport(named)) return [...names, ...membersOf(named.name) ?? ["default", "scryptSync"]];
  for (const entry of named.elements) if (!entry.isTypeOnly) names.push(entry.propertyName?.text ?? entry.name.text);
  return names;
}

function markUsed(used: NativeCryptoRuntimeCapabilities, name: string): void {
  if (name === "crypto") return;
  used.nodeApi = true;
  if (name === "scryptSync") used.scrypt = true;
  if (name === "default") used.defaultObject = true;
}

export const nativeCryptoFeature: FeatureModule<NativeCryptoBindings, NativeCryptoRuntimeCapabilities> = {
  id: "native:crypto",
  importsLoweredBySymbol: ["crypto"],
  collectBindings(program: ts.Program, membersOf: MembersOf): NativeCryptoBindings {
    const names = new Set<string>();
    const used: NativeCryptoRuntimeCapabilities = { nodeApi: false, scrypt: false, defaultObject: false };
    for (const source of program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      for (const stmt of source.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) ||
          stmt.moduleSpecifier.text !== "native:crypto") continue;
        for (const name of importedNames(stmt.importClause, membersOf)) markUsed(used, name);
        const named = stmt.importClause?.namedBindings;
        if (!named || !ts.isNamedImports(named)) continue;
        for (const entry of named.elements) {
          if ((entry.propertyName?.text ?? entry.name.text) === "crypto") names.add(entry.name.text);
        }
      }
    }
    return { names, used };
  },
  collectRuntimeCapabilities(params): void {
    const { used } = params.bindings;
    if (used.nodeApi) params.manifest.nativeCrypto.nodeApi = true;
    if (used.scrypt) params.manifest.nativeCrypto.scrypt = true;
    if (used.defaultObject) params.manifest.nativeCrypto.defaultObject = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    for (const name of params.importedNames) markUsed(params.manifest.nativeCrypto, name);
  },
  runtimeCapabilitiesFromManifest(params): NativeCryptoRuntimeCapabilities {
    return params.manifest.nativeCrypto;
  },
  runtimeModules(params) {
    const { nodeApi, scrypt, defaultObject } = params.capabilities;
    const entries = nodeApi ? ["runtime/index.ts"] : [];
    if (scrypt) entries.push("runtime/scrypt.ts");
    if (defaultObject) entries.push("runtime/default.ts");
    return entries.map((entry) => ({ entryPath: resolve(import.meta.dir, entry) }));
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
