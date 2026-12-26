import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeRouterBindings } from "./contract.ts";

export interface NativeRouterTransformParams {
  statements: TopLevelStmt[];
  bindings: NativeRouterBindings;
}

export function transformNativeRouterStatements(
  params: NativeRouterTransformParams,
): TopLevelStmt[] {
  if (!params.bindings.hasNativeRouterImport) {
    return params.statements;
  }

  return params.statements;
}
