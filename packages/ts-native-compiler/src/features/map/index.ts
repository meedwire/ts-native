/**
 * Native map feature orchestrator.
 *
 * Keeps compile pipeline modular by feature while preserving current
 * runtime/pass implementations.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeMapPass } from "./resolve-pass.ts";
import type { NativeMapRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeMapBindings,
  type NativeMapBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeMapBindings } from "./bindings.ts";

export const nativeMapFeature: FeatureModule<
  NativeMapBindings,
  NativeMapRuntimeCapabilities
> = {
  id: "native:map",
  collectBindings(program: ts.Program): NativeMapBindings {
    return collectGlobalNativeMapBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeMap) return;
    params.manifest.nativeMap.fullObject = true;
    params.manifest.nativeMap.constructor = true;
    params.manifest.nativeMap.size = true;
    params.manifest.nativeMap.set = true;
    params.manifest.nativeMap.get = true;
    params.manifest.nativeMap.has = true;
    params.manifest.nativeMap.delete = true;
    params.manifest.nativeMap.clear = true;
    params.manifest.nativeMap.keys = true;
    params.manifest.nativeMap.values = true;
    params.manifest.nativeMap.entries = true;
    params.manifest.nativeMap.forEach = true;
    params.manifest.nativeMap.iterator = true;
    params.manifest.nativeMap.groupBy = params.bindings.groupsBy;
  },
  runtimeCapabilitiesFromManifest(params): NativeMapRuntimeCapabilities {
    return params.manifest.nativeMap;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeMap) return [];
    return [
      {
        entryPath: resolve(import.meta.dir, "runtime/index.ts"),
        includeInTypedLayoutPass: true,
      },
      ...(params.capabilities.groupBy ? [{ entryPath: resolve(import.meta.dir, "runtime/group-by.ts"), includeInTypedLayoutPass: true }] : []),
    ];
  },
  transformStatements(params) {
    return resolveNativeMapPass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const mapName of bindings.mapNames) {
      namesToSkip.add(mapName);
    }
  },
};
