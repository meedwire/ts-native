/** Where a thread keeps the address of its instance: a TLS slot, which is in the thread's TEB. */
import { foreign } from "native:ffi";
import type { u32, usize } from "native:ffi";

"use raw";

const placeC = foreign.lib("c");
const placeAlloc = placeC.fn<() => u32>("TlsAlloc");
const placeAt = placeC.fn<(offset: usize) => void>("ntsc_threads_place");

/** Before the first thread. Returns 0 when there is no place: only the first 64 slots are in the TEB itself. */
export function threadPlace(): number {
  const slot = placeAlloc();
  if (slot >= 64) return 0;
  placeAt(0x1480 + slot * 8);
  return 1;
}
