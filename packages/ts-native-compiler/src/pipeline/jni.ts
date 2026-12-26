import { parseGeneratedSource } from "../ir/source-node.ts";
import ts from "typescript";
import type { FeatureState } from "../features/contracts.ts";
import {
  collectNativeJniIntegrationMetadata,
  type NativeJniClassMetadata,
  type NativeJniIntegrationMetadata,
} from "../features/jni/metadata.ts";

export interface NativeJniAugmentedBindings {
  hasNativeJni: boolean;
  rawJniExportNames?: string[];
  hasRawJniExports?: boolean;
  decoratedClasses?: NativeJniClassMetadata[];
  hasDecoratorMetadata?: boolean;
}

export function collectNativeJniPipelineMetadata(params: {
  orderedSources: readonly ts.SourceFile[];
  checker: ts.TypeChecker;
}): NativeJniIntegrationMetadata {
  return collectNativeJniIntegrationMetadata({
    orderedSources: params.orderedSources,
    checker: params.checker,
  });
}

export function hydrateNativeJniFeatureBindings(params: {
  featureStates: FeatureState[];
  metadata: NativeJniIntegrationMetadata;
}): void {
  const state = params.featureStates.find(
    (entry) => entry.feature.id === "native:jni",
  ) as FeatureState<NativeJniAugmentedBindings> | undefined;
  if (!state) return;
  state.bindings = {
    ...state.bindings,
    hasNativeJni:
      state.bindings.hasNativeJni || params.metadata.hasDecoratorMetadata,
    rawJniExportNames: [...params.metadata.rawJniExportNames],
    hasRawJniExports: params.metadata.hasRawJniExports,
    decoratedClasses: [...params.metadata.decoratedClasses],
    hasDecoratorMetadata: params.metadata.hasDecoratorMetadata,
  };
}

export function createNativeJniLoweringSources(params: {
  metadata: NativeJniIntegrationMetadata;
}): ts.SourceFile[] {
  return params.metadata.loweringVirtualSources.map((entry) =>
    parseGeneratedSource(entry.virtualPath, entry.source, entry.virtualPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  );
}

export function collectNativeJniIntegrationErrors(params: {
  metadata: NativeJniIntegrationMetadata;
  /**
   * Algum modulo virtual instalou um host JNI sintetico. O compilador nao sabe
   * qual framework o produziu: recebe apenas o fato declarado pelo provider.
   */
  hasSyntheticJniHost: boolean;
}): string[] {
  const errors: string[] = [];
  const hasSyntheticHost = params.hasSyntheticJniHost;

  if (params.metadata.hasRawJniExports && params.metadata.hasDecoratorMetadata) {
    errors.push(
      "[compile] [native:jni] exports raw `Java_*` e metadata class/decorator nao podem coexistir; mantenha um unico path JNI ABI",
    );
  }

  if (
    hasSyntheticHost &&
    (params.metadata.hasRawJniExports || params.metadata.hasDecoratorMetadata)
  ) {
    errors.push(
      "[compile] [native:jni] host JNI sintetico de modulo virtual nao pode coexistir com ABI JNI definida no source; mantenha um unico path JNI ABI",
    );
  }

  return errors;
}
