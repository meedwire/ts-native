/** How many cores work now. */
import { foreign } from "native:ffi";
import type { i32, isize } from "native:ffi";

"use raw";

const threadSysconf = foreign.lib("c").fn<(name: i32) => isize>("sysconf");

export function threadCores(): number {
  return threadSysconf(58); // _SC_NPROCESSORS_ONLN
}
