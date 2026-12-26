import { foreign, type i32 } from "native:ffi";

const libc = foreign.lib("c");
const probeI32 = libc.fn<(value: i32) => i32>("ntsc_ffi_probe_i32");

export function triggerHeapDoubleI32(): i32 {
  const value = 0.815 * 1000;
  return probeI32(value);
}
