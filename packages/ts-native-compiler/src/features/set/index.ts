/**
 * Native set feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeSetPass } from "./resolve-pass.ts";
import type { NativeSetRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeSetBindings,
  type NativeSetBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeSetBindings } from "./bindings.ts";

export const nativeSetFeature: FeatureModule<
  NativeSetBindings,
  NativeSetRuntimeCapabilities
> = {
  id: "native:set",
  collectBindings(program: ts.Program): NativeSetBindings {
    return collectGlobalNativeSetBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeSet) return;
    params.manifest.nativeSet.fullObject = true;
    params.manifest.nativeSet.constructor = true;
    params.manifest.nativeSet.size = true;
    params.manifest.nativeSet.add = true;
    params.manifest.nativeSet.has = true;
    params.manifest.nativeSet.delete = true;
    params.manifest.nativeSet.clear = true;
    params.manifest.nativeSet.keys = true;
    params.manifest.nativeSet.values = true;
    params.manifest.nativeSet.entries = true;
    params.manifest.nativeSet.forEach = true;
    params.manifest.nativeSet.iterator = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeSetRuntimeCapabilities {
    return params.manifest.nativeSet;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeSet) return [];
    return [
      {
        entryPath: resolve(import.meta.dir, "runtime/index.ts"),
        includeInTypedLayoutPass: true,
      },
    ];
  },
  transformStatements(params) {
    return resolveNativeSetPass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const setName of bindings.setNames) {
      namesToSkip.add(setName);
    }
  },
};
