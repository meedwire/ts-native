/** How many cores work now. */
import { foreign } from "native:ffi";
import type { u32 } from "native:ffi";

"use raw";

const threadActive = foreign.lib("c").fn<(group: u32) => u32>("GetActiveProcessorCount");

export function threadCores(): number {
  return threadActive(0xffff); // ALL_PROCESSOR_GROUPS
}
