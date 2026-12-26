/**
 * native:mem feature orchestrator.
 *
 * `native:mem` is a raw pointer load/store lane for systems code (the
 * self-hosted runtime). It has no C runtime and no capability manifest key — the
 * `mem.*` members are rewritten to flat intrinsics by resolveNativeMemPass and
 * lowered inline in the emitter to sized loads/stores.
 */
import ts from "typescript";
import { resolveNativeMemPass } from "./resolve-pass.ts";
import type { FeatureModule } from "../contracts.ts";

export interface NativeMemBindings {
  hasNativeMem: boolean;
  memNames: Set<string>;
}

// native:mem carries no runtime-capability state (mode: none).
export type NativeMemCapabilities = Record<string, never>;

function collectNativeMemBindings(program: ts.Program): NativeMemBindings {
  const bindings: NativeMemBindings = {
    hasNativeMem: false,
    memNames: new Set<string>(),
  };
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      if (stmt.moduleSpecifier.text !== "native:mem") continue;
      bindings.hasNativeMem = true;
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "mem") bindings.memNames.add(entry.name.text);
      }
    }
  }
  return bindings;
}

export const nativeMemFeature: FeatureModule<
  NativeMemBindings,
  NativeMemCapabilities
> = {
  id: "native:mem",
  collectBindings(program: ts.Program): NativeMemBindings {
    return collectNativeMemBindings(program);
  },
  collectRuntimeCapabilities(): void {
    // no capability manifest key
  },
  runtimeCapabilitiesFromManifest(): NativeMemCapabilities {
    return {};
  },
  runtimeModules(): [] {
    // Lowered entirely inline; no woven TS runtime module.
    return [];
  },
  transformStatements(params) {
    return resolveNativeMemPass({
      statements: params.statements,
      checker: params.checker,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const memName of bindings.memNames) {
      namesToSkip.add(memName);
    }
  },
};
