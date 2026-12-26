/**
 * Feature runtimes written in TypeScript call libc through native:ffi and touch
 * memory through native:mem. Those features resolve the user program's calls
 * only, so a feature whose runtime uses them resolves the runtime's calls with
 * this pass, from its own transform (the GC and timers kernels do the same).
 */
import type ts from "typescript";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import { collectNativeFfiBindingsFromSources } from "./bindings.ts";
import { resolveForeignAddressPass } from "./foreign-address-pass.ts";
import { resolveNativeMemPass } from "../mem/resolve-pass.ts";
import { resolveNativeFfiPass } from "./transform.ts";

export function lowerSelfHostedRuntimeSystemCalls(params: {
  statements: TopLevelStmt[];
  orderedSources: readonly ts.SourceFile[];
  checker: ts.TypeChecker;
  topLevelRenames?: ReadonlyMap<string, string>;
}): TopLevelStmt[] {
  let statements = resolveForeignAddressPass({
    statements: params.statements,
    orderedSources: params.orderedSources,
  });
  const ffiBindings = collectNativeFfiBindingsFromSources(params.orderedSources, params.checker);
  if (ffiBindings.hasNativeFfi) {
    statements = resolveNativeFfiPass({
      statements,
      bindings: ffiBindings,
      topLevelRenames: params.topLevelRenames,
    });
  }
  return resolveNativeMemPass({
    statements,
    checker: params.checker,
    orderedSources: params.orderedSources,
  });
}
