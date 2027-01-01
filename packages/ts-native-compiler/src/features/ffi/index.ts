/**
 * native:ffi feature orchestrator.
 */
import ts from "typescript";
import {
  collectGlobalNativeFfiBindings,
  collectNativeFfiBindingsFromSources,
  collectSystemLibraryImports,
} from "./bindings.ts";
import { compiledFfiNames, resolveNativeFfiPass } from "./transform.ts";
import { resolveForeignAddressPass } from "./foreign-address-pass.ts";
import type { FeatureModule } from "../contracts.ts";
import type { NativeFfiBindings } from "./bindings.ts";

export type { NativeFfiBindings } from "./bindings.ts";
// Reexportado para o pipeline (so features/* importa o interior de uma feature).
export { collectSystemLibraryImports as nativeFfiSystemLibraryImports };

/** The same for the sources of a feature's runtime, whose calls are not among the program's bindings. */
export function nativeFfiRuntimeLibraryImports(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): Map<string, string[]> {
  return collectSystemLibraryImports(collectNativeFfiBindingsFromSources(sources, checker));
}

type NativeFfiRuntimeCapabilities = Record<string, never>;

// Aliases de ponteiro declarados pelo PROJETO, reexportados pela feature: quem
// esta fora de features/* nao importa o interior de uma feature.
export { registerFfiPointerTypeAlias, clearRegisteredFfiPointerTypeAliases } from "./bindings.ts";

export const nativeFfiFeature: FeatureModule<
  NativeFfiBindings,
  NativeFfiRuntimeCapabilities
> = {
  id: "native:ffi",
  collectBindings(program: ts.Program): NativeFfiBindings {
    return collectGlobalNativeFfiBindings(program);
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest(): NativeFfiRuntimeCapabilities {
    return {};
  },
  validatePrerequisites(params): string[] {
    const errors = [...params.bindings.errors];
    // `foreign.lib("<dll>")` nomeia uma DLL: so o alvo windows tem import por nome.
    if (params.platform !== "windows") {
      for (const [library, symbols] of collectSystemLibraryImports(params.bindings)) {
        errors.push(
          `[compile] [native:ffi] biblioteca de sistema "${library}" (${symbols.slice(0, 3).join(", ")}) só existe no alvo windows; use uma biblioteca lógica ou um arquivo por plataforma (.windows.ts)`,
        );
      }
    }
    return errors;
  },
  runtimeModules() {
    return [];
  },
  transformStatements(params) {
    if (!params.bindings.hasNativeFfi) return params.statements;
    // Consume foreign.addressOf/symbolAddress first so the FFI-call resolver never
    // sees them as unknown foreign methods.
    const withAddresses = resolveForeignAddressPass({
      statements: params.statements,
      orderedSources: params.orderedSources,
    });
    return resolveNativeFfiPass({
      statements: withAddresses,
      bindings: params.bindings,
      orderedSources: params.orderedSources,
      topLevelRenames: params.topLevelRenames,
    });
  },
  extendSkipNames(): void {},
  compiledNames: compiledFfiNames,
};
