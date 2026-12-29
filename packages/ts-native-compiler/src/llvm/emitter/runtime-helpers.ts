/**
 * Final runtime helper emission appended after program/functions.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { EmitterContext } from "./context.ts";
import { emitArrayGrowHelper, emitRuntimeCoreHelpers } from "./runtime-core.ts";
import { emitStringAppendHelpers } from "./string-append.ts";
import { emitTextJoinHelper } from "./text-join.ts";

export function emitRuntimeHelpers(ctx: EmitterContext): void {
  emitRuntimeCoreHelpers(ctx);
  // The helpers above grow lists too.
  emitArrayGrowHelper(ctx);
  emitStringAppendHelpers(ctx);
  emitTextJoinHelper(ctx);
  if (ctx.runtimeStrcatUsed) {
    ctx.asm.emitRuntimeStrcat();
  }
  if (ctx.runtimeArrayIndexHelperUsed) {
    ctx.asm.emitRuntimeArrayIndexHelper();
  }
  if (ctx.runtimeApplyCallUsed) {
    // The same minimum as a call through a value: every declared parameter is materialized.
    ctx.asm.emitRuntimeApplyCall(ctx.functionDecls.reduce((count, fn) => Math.max(count, fn.params.length), 0));
  }
  if (ctx.runtimeStrsliceUsed) {
    ctx.asm.emitRuntimeStrslice();
  }
  if (
    ctx.runtimeNumberHelpersUsed ||
    ctx.runtimePerformanceNowHelperUsed ||
    ctx.runtimePerformanceTimeOriginHelperUsed ||
    ctx.runtimePerformanceHelpersUsed
  ) {
    ctx.asm.emitRuntimeNumberHelpers();
  }
  if (ctx.runtimeCryptoHelpersUsed) {
    ctx.asm.emitRuntimeCryptoHelpers();
  }
  if (ctx.runtimePerformanceTimeOriginHelperUsed || ctx.runtimePerformanceHelpersUsed) {
    ctx.asm.emitRuntimePerformanceHelpers();
  } else if (ctx.runtimePerformanceNowHelperUsed) {
    ctx.asm.emitRuntimePerformanceNowHelper();
  }
}
