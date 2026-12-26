/**
 * native:gc feature orchestrator.
 *
 * Unlike other features, the GC is not import-triggered: every program has it, a library and an executable alike. The
 * compiler weaves the TS GC kernel (runtime/gc/kernel.ts) and runs the FFI/foreign/native:mem resolve passes over it
 * (the FFI and mem features seed their bindings from the user program only, not from another feature's woven module).
 *
 * The `selfHosted` capability flag is set on the manifest in the compiler entry.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeGcRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { collectNativeFfiBindingsFromSources } from "../ffi/bindings.ts";
import { resolveNativeFfiPass } from "../ffi/transform.ts";
import { resolveForeignAddressPass } from "../ffi/foreign-address-pass.ts";
import { resolveNativeMemPass } from "../mem/resolve-pass.ts";
import type { FeatureModule } from "../contracts.ts";

export interface NativeGcBindings {
  // GC is always-available; nothing is collected from user source.
  present: boolean;
}

export const nativeGcFeature: FeatureModule<
  NativeGcBindings,
  NativeGcRuntimeCapabilities
> = {
  id: "native:gc",
  collectBindings(): NativeGcBindings {
    return { present: true };
  },
  collectRuntimeCapabilities(): void {
    // selfHosted is set on the manifest by the compiler entry.
  },
  runtimeCapabilitiesFromManifest(params): NativeGcRuntimeCapabilities {
    return params.manifest.nativeGc;
  },
  runtimeModules(params) {
    if (!params.capabilities.selfHosted) return [];
    return [{ entryPath: resolve(import.meta.dir, "../../runtime/gc/kernel.ts") }];
  },
  transformStatements(params) {
    const selfHosting = params.orderedSources.some((src) =>
      src.fileName.endsWith("runtime/gc/kernel.ts"),
    );
    if (!selfHosting) return params.statements;
    let statements = resolveForeignAddressPass({
      statements: params.statements,
      orderedSources: params.orderedSources,
    });
    const ffiBindings = collectNativeFfiBindingsFromSources(
      params.orderedSources,
      params.checker,
    );
    if (ffiBindings.hasNativeFfi) {
      statements = resolveNativeFfiPass({
        statements,
        bindings: ffiBindings,
        topLevelRenames: params.topLevelRenames,
      });
    }
    statements = resolveNativeMemPass({
      statements,
      checker: params.checker,
      orderedSources: params.orderedSources,
    });
    return statements;
  },
  extendSkipNames(): void {},
};
