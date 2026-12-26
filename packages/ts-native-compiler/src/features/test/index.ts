/**
 * Native test feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeTestRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeTestBindings,
  type NativeTestBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeTestBindings } from "./bindings.ts";

export interface NativeTestFeatureCapabilities
  extends NativeTestRuntimeCapabilities {
  consoleName: string | null;
}

export const nativeTestFeature: FeatureModule<
  NativeTestBindings,
  NativeTestFeatureCapabilities
> = {
  id: "native:test",
  collectBindings(program: ts.Program): NativeTestBindings {
    return collectGlobalNativeTestBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeTest.describe = params.bindings.describeNames.size > 0;
    params.manifest.nativeTest.it = params.bindings.itNames.size > 0;
    params.manifest.nativeTest.expect = params.bindings.expectNames.size > 0;
    params.manifest.nativeTest.summary = params.bindings.hasNativeTest;
  },
  runtimeCapabilitiesFromManifest(params): NativeTestFeatureCapabilities {
    let consoleName: string | null = null;
    for (const state of params.featureStates) {
      if (state.feature.id !== "native:console") continue;
      const binding = state.bindings as { consoleName: string | null };
      consoleName = binding.consoleName;
      break;
    }
    return {
      ...params.manifest.nativeTest,
      consoleName,
    };
  },
  validatePrerequisites(params): string[] {
    if (!params.bindings.hasNativeTest) return [];
    for (const state of params.featureStates) {
      if (state.feature.id !== "native:console") continue;
      const binding = state.bindings as { consoleName: string | null };
      if (binding.consoleName) return [];
    }
    return [
      "[compile] native:test requer import de native:console no programa (ex.: import { console } from \"native:console\")",
    ];
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativeTest || !params.capabilities.consoleName) {
      return [];
    }
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params): TopLevelStmt[] {
    if (!params.bindings.hasNativeTest) return params.statements;
    return [
      ...params.statements,
      {
        kind: "expr",
        ir: {
          kind: "Call",
          callee: { kind: "Identifier", name: "__ntsc_test_finalize" },
          args: [],
        },
      },
    ];
  },
  extendSkipNames(): void {},
};
