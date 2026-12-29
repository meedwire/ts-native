/**
 * native:string feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeStringPass, usesDynamicStringMethods, usesDynamicStringMethodsInRuntime, stringMemberRuntimes, usesNativeStringMembers } from "./resolve-pass.ts";
import { unicodeStringRuntimes } from "./unicode.ts";
import type { NativeStringRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeStringBindings,
  type NativeStringBindings,
} from "./bindings.ts";
import type { FeatureModule, PreparedFeatureRuntimeModule } from "../contracts.ts";

export type { NativeStringBindings } from "./bindings.ts";
export { unicodeStringProblem } from "./unicode.ts";

/** runtime/dynamic.ts is among the woven sources (asked for by the program or by a runtime). */
function dynamicDispatcherWoven(runtimeModules: readonly PreparedFeatureRuntimeModule[]): boolean {
  return runtimeModules.some((runtimeModule) =>
    runtimeModule.orderedSources.some((source) => source.fileName.endsWith("/string/runtime/dynamic.ts")));
}

export const nativeStringFeature: FeatureModule<
  NativeStringBindings,
  NativeStringRuntimeCapabilities
> = {
  id: "native:string",
  collectBindings(program: ts.Program): NativeStringBindings {
    const bindings = collectGlobalNativeStringBindings(program), checker = program.getTypeChecker(), orderedSources = program.getSourceFiles();
    const unicode = unicodeStringRuntimes(program), checkerByFile = new Map(orderedSources.map((source) => [source.fileName, checker]));
    unicode.push(...stringMemberRuntimes({ orderedSources, checkerByFile }));
    return { ...bindings, dynamicMethods: bindings.hasNativeString && usesDynamicStringMethods(program), unicode: unicode.sort() };
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeString) return;
    params.manifest.nativeString.enabled = true;
    params.manifest.nativeString.unicode = params.bindings.unicode ?? [];
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    if (usesNativeStringMembers(params)) params.manifest.nativeString.enabled = true;
    const { unicode } = params.manifest.nativeString;
    const more = stringMemberRuntimes(params).filter((runtime) => !unicode.includes(runtime));
    if (more.length > 0) params.manifest.nativeString.unicode = [...unicode, ...more].sort();
    // Only a runtime that is actually woven is scanned (includeAllRuntimeModules), so a program whose
    // runtimes never call a string method on an `any` receiver does not get the dispatcher.
    if (usesDynamicStringMethodsInRuntime(params)) {
      params.manifest.nativeString.enabled = true;
      params.manifest.nativeString.dynamicMethods = true;
    }
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size >= 0) params.manifest.nativeString.enabled = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeStringRuntimeCapabilities {
    return params.manifest.nativeString;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeString && !params.capabilities.enabled) return [];
    const modules = [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.bindings.dynamicMethods === true || params.capabilities.dynamicMethods) modules.push({ entryPath: resolve(import.meta.dir, "runtime/dynamic.ts") });
    for (const runtime of params.capabilities.unicode) modules.push({ entryPath: resolve(import.meta.dir, `runtime/${runtime}.ts`) });
    return modules;
  },
  transformStatements(params) {
    return resolveNativeStringPass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
      dynamicDispatch: params.bindings.dynamicMethods === true || dynamicDispatcherWoven(params.runtimeModules),
    });
  },
  extendSkipNames(): void {},
};
