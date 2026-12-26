/**
 * native:time feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeTimeRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeTimeBindings,
  type NativeTimeBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeTimeBindings } from "./bindings.ts";

function markNativeTimeCapabilityByImport(
  caps: NativeTimeRuntimeCapabilities,
  importedName: string,
): void {
  switch (importedName) {
    case "nowMs":
      caps.nowMs = true;
      return;
    case "parse":
      caps.parse = true;
      return;
    case "fromPartsUTC":
      caps.fromPartsUTC = true;
      return;
    case "fromPartsLocal":
      caps.fromPartsLocal = true;
      return;
    case "getPartUTC":
      caps.getPartUTC = true;
      return;
    case "getPartLocal":
      caps.getPartLocal = true;
      return;
    case "timezoneOffset":
      caps.timezoneOffset = true;
      return;
    case "formatIso":
      caps.formatIso = true;
      return;
    case "formatUtc":
      caps.formatUtc = true;
      return;
    case "formatLocal":
      caps.formatLocal = true;
      return;
    case "formatDate":
      caps.formatDate = true;
      return;
    case "formatTime":
      caps.formatTime = true;
      return;
    case "formatLocale":
      caps.formatLocale = true;
      return;
    case "formatLocaleDate":
      caps.formatLocaleDate = true;
      return;
    case "formatLocaleTime":
      caps.formatLocaleTime = true;
      return;
    case "nan":
      caps.nan = true;
      return;
    default:
      return;
  }
}

function hasAnyNativeTimeCapability(
  caps: NativeTimeRuntimeCapabilities,
): boolean {
  return (
    caps.nowMs ||
    caps.parse ||
    caps.fromPartsUTC ||
    caps.fromPartsLocal ||
    caps.getPartUTC ||
    caps.getPartLocal ||
    caps.timezoneOffset ||
    caps.formatIso ||
    caps.formatUtc ||
    caps.formatLocal ||
    caps.formatDate ||
    caps.formatTime ||
    caps.formatLocale ||
    caps.formatLocaleDate ||
    caps.formatLocaleTime ||
    caps.nan
  );
}

export const nativeTimeFeature: FeatureModule<
  NativeTimeBindings,
  NativeTimeRuntimeCapabilities
> = {
  id: "native:time",
  collectBindings(program: ts.Program): NativeTimeBindings {
    return collectGlobalNativeTimeBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeTime) return;
    const caps = params.manifest.nativeTime;
    caps.nowMs = params.bindings.nowMsNames.size > 0;
    caps.parse = params.bindings.parseNames.size > 0;
    caps.fromPartsUTC = params.bindings.fromPartsUtcNames.size > 0;
    caps.fromPartsLocal = params.bindings.fromPartsLocalNames.size > 0;
    caps.getPartUTC = params.bindings.getPartUtcNames.size > 0;
    caps.getPartLocal = params.bindings.getPartLocalNames.size > 0;
    caps.timezoneOffset = params.bindings.timezoneOffsetNames.size > 0;
    caps.formatIso = params.bindings.formatIsoNames.size > 0;
    caps.formatUtc = params.bindings.formatUtcNames.size > 0;
    caps.formatLocal = params.bindings.formatLocalNames.size > 0;
    caps.formatDate = params.bindings.formatDateNames.size > 0;
    caps.formatTime = params.bindings.formatTimeNames.size > 0;
    caps.formatLocale = params.bindings.formatLocaleNames.size > 0;
    caps.formatLocaleDate = params.bindings.formatLocaleDateNames.size > 0;
    caps.formatLocaleTime = params.bindings.formatLocaleTimeNames.size > 0;
    caps.nan = params.bindings.nanNames.size > 0;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    const caps = params.manifest.nativeTime;
    for (const importedName of params.importedNames) {
      markNativeTimeCapabilityByImport(caps, importedName);
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeTimeRuntimeCapabilities {
    return params.manifest.nativeTime;
  },
  runtimeModules(params) {
    if (
      !params.bindings.hasNativeTime &&
      !hasAnyNativeTimeCapability(params.capabilities)
    ) {
      return [];
    }
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(namesToSkip, bindings): void {
    const allSets: ReadonlyArray<Set<string>> = [
      bindings.nowMsNames,
      bindings.parseNames,
      bindings.fromPartsUtcNames,
      bindings.fromPartsLocalNames,
      bindings.getPartUtcNames,
      bindings.getPartLocalNames,
      bindings.timezoneOffsetNames,
      bindings.formatIsoNames,
      bindings.formatUtcNames,
      bindings.formatLocalNames,
      bindings.formatDateNames,
      bindings.formatTimeNames,
      bindings.formatLocaleNames,
      bindings.formatLocaleDateNames,
      bindings.formatLocaleTimeNames,
      bindings.nanNames,
    ];
    for (const set of allSets) {
      for (const name of set) {
        namesToSkip.add(name);
      }
    }
  },
};
