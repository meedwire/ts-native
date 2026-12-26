/** How many cores work now (Linux and Android). */
import { foreign } from "native:ffi";
import type { i32 } from "native:ffi";

"use raw";

const threadOnline = foreign.lib("c").fn<() => i32>("get_nprocs");

export function threadCores(): number {
  return threadOnline();
}
