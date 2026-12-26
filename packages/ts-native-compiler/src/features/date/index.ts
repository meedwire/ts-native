/**
 * native:date feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeDatePass } from "./resolve-pass.ts";
import {
  collectGlobalNativeDateBindings,
  type NativeDateBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeDateBindings } from "./bindings.ts";

export const nativeDateFeature: FeatureModule<
  NativeDateBindings,
  {}
> = {
  id: "native:date",
  collectBindings(program: ts.Program): NativeDateBindings {
    return collectGlobalNativeDateBindings(program);
  },
  collectRuntimeCapabilities(): void {
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    // A feature runtime that constructs Dates (native:tls's certificate times) weaves ours too.
    if (params.importedNames.has("Date")) params.bindings.hasNativeDate = true;
  },
  runtimeCapabilitiesFromManifest() {
    return {};
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeDate) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return resolveNativeDatePass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const localName of bindings.dateNames) {
      namesToSkip.add(localName);
    }
  },
};
