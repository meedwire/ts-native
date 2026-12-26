/**
 * native:ts feature orchestrator.
 *
 * Exposes the documented intrinsic catalog for advanced use and feature runtimes.
 */
import ts from "typescript";
import { resolveNativeTsPass } from "./resolve-pass.ts";
import {
  collectGlobalNativeTsBindings,
  type NativeTsBindings,
} from "./catalog.ts";
import type { FeatureModule } from "../contracts.ts";

type NativeTsRuntimeCapabilities = Record<string, never>;

export const nativeTsFeature: FeatureModule<
  NativeTsBindings,
  NativeTsRuntimeCapabilities
> = {
  id: "native:ts",
  collectBindings(program: ts.Program): NativeTsBindings {
    return collectGlobalNativeTsBindings(program);
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest(): NativeTsRuntimeCapabilities {
    return {};
  },
  runtimeModules() {
    return [];
  },
  transformStatements(params) {
    return resolveNativeTsPass({
      statements: params.statements,
      checker: params.checker,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(): void {},
};
