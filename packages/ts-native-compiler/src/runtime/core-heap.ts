/**
 * Runtime-core capability helpers and symbol contracts.
 */
import type { DynamicRuntimeCapabilities } from "./capability-types.ts";

export function needsHeapCoreRuntime(
  capabilities: DynamicRuntimeCapabilities,
): boolean {
  return (
    capabilities.heapCore ||
    capabilities.objectLiteral ||
    capabilities.arrayLiteral ||
    capabilities.closure ||
    capabilities.errorObject ||
    capabilities.memberAccess ||
    capabilities.optionalChain
  );
}

export function needsIndexReadHelper(
  capabilities: DynamicRuntimeCapabilities,
): boolean {
  return capabilities.indexRead;
}
