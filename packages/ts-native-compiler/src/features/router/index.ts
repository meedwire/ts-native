/**
 * native:router feature orchestrator.
 *
 * Detecta rotas de `app/` para gerar o contrato mínimo de roteamento V1.
 */
import ts from "typescript";
import type { FeatureModule } from "../contracts.ts";
import {
  NATIVE_ROUTER_FEATURE_ID,
  type NativeRouterBindings,
} from "./contract.ts";
import { collectNativeRouterBindings } from "./routeDiscovery.ts";
import { transformNativeRouterStatements } from "./transform.ts";

type NativeRouterRuntimeCapabilities = Record<string, never>;

export const nativeRouterFeature: FeatureModule<
  NativeRouterBindings,
  NativeRouterRuntimeCapabilities
> = {
  id: NATIVE_ROUTER_FEATURE_ID,
  collectBindings(program: ts.Program): NativeRouterBindings {
    return collectNativeRouterBindings(program);
  },
  collectRuntimeCapabilities(): void {
    // no-op for V1: só validação de estrutura de rotas no compile-time.
  },
  runtimeCapabilitiesFromManifest(): NativeRouterRuntimeCapabilities {
    return {};
  },
  runtimeModules() {
    return [];
  },
  validatePrerequisites(params): string[] {
    if (!params.bindings.hasNativeRouterImport && params.bindings.discovery.appDir === null) return [];
    return params.bindings.discovery.errors;
  },
  transformStatements(params) {
    return transformNativeRouterStatements({
      statements: params.statements,
      bindings: params.bindings,
    });
  },
  extendSkipNames(): void {},
};
