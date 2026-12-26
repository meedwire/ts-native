/** Where a thread keeps the address of its instance on x86_64: a pthread key, whose value is at %gs:key*8. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const placeC = foreign.lib("c");
const placeCalloc = placeC.fn<(count: usize, size: usize) => ptr>("calloc");
const placeFree = placeC.fn<(address: ptr) => void>("free");
const placeKey = placeC.fn<(key: ptr, end: ptr) => i32>("pthread_key_create");
const placeAt = placeC.fn<(offset: usize) => void>("ntsc_threads_place");

/** Before the first thread. Returns 0 when there is no place. */
export function threadPlace(): number {
  const slot = placeCalloc(1, 8);
  if (slot === 0) return 0;
  const made = placeKey(slot, 0) === 0 ? 1 : 0;
  if (made !== 0) placeAt(mem.readUsize(slot, 0) * 8);
  placeFree(slot);
  return made;
}
