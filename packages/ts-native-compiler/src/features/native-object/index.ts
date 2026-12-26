/**
 * native:object: an object of the system as a value of TypeScript, given back when nobody uses it any more.
 *
 * The class is an ordinary module of the program (`runtime/object.ts`), so the checker, the strong mode and the typed
 * layout see it like any other. What the feature adds is the plan of who owns each object (`ownership.ts`).
 */
import { resolve } from "path";
import ts from "typescript";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { OwnershipPlan } from "../../parser/ownership.ts";
import type { FeatureModule } from "../contracts.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import { planOwnership } from "./ownership.ts";

/** The module of the class: what `apple:` and `android:` generate imports it by its path. */
export const NATIVE_OBJECT_SOURCE = resolve(import.meta.dir, "runtime/object.ts");
/** A reference without the class, as the host of an app keeps its Activity, needs the runtime of the system too. */
const REFERENCE = resolve(import.meta.dir, "runtime/reference.");

/** The plan of a program, or nothing for one without objects of the system. `sources` may be only some of its files, which are `all`. */
export function planNativeObjects(program: ts.Program, sources: readonly ts.SourceFile[], collected: boolean, all = sources): OwnershipPlan | undefined {
  const base = all.find((source) => source.fileName === NATIVE_OBJECT_SOURCE);
  return base === undefined ? undefined : planOwnership({ checker: program.getTypeChecker(), base, sources, collected });
}

interface NativeObjectBindings { used: boolean; referred: boolean }
interface NativeObjectCapabilities { entry: "kept" | "system" | undefined }

export const nativeObjectFeature: FeatureModule<NativeObjectBindings, NativeObjectCapabilities> = {
  id: "native:object",
  collectBindings(program) { return {
    used: program.getSourceFile(NATIVE_OBJECT_SOURCE) !== undefined, referred: program.getSourceFiles().some((source) => source.fileName.startsWith(REFERENCE)),
  }; },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest(params) { return { entry: params.bindings.used && params.manifest.nativeGc.selfHosted ? "kept" : params.bindings.referred ? "system" : undefined }; },
  runtimeModules(params) { return params.capabilities.entry === undefined ? [] : [{ entryPath: resolve(import.meta.dir, `runtime/${params.capabilities.entry}.ts`) }]; },
  transformStatements(params): TopLevelStmt[] {
    if (params.runtimeModules.length === 0) return params.statements;
    const { statements, orderedSources, checker, topLevelRenames } = params;
    return lowerSelfHostedRuntimeSystemCalls({ statements, orderedSources, checker, topLevelRenames });
  },
  extendSkipNames(): void {},
};
