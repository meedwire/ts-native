/** The memory and the start of a thread. The system gives the stack; the instance is a block of its own (place.windows.ts). */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc, timerPageFree } from "../../timers/runtime/pages.ts";

"use raw";

const threadStartC = foreign.lib("c");
const threadCalloc = threadStartC.fn<(count: usize, size: usize) => ptr>("calloc");
const threadFree = threadStartC.fn<(address: ptr) => void>("free");
const threadAttrInit = threadStartC.fn<(attributes: ptr) => i32>("pthread_attr_init");
const threadAttrDestroy = threadStartC.fn<(attributes: ptr) => i32>("pthread_attr_destroy");
const threadAttrStackSize = threadStartC.fn<(attributes: ptr, bytes: usize) => i32>("pthread_attr_setstacksize");
const threadCreate = threadStartC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const threadDetach = threadStartC.fn<(thread: usize) => i32>("pthread_detach");

/** Zeroed memory for a thread; 0 when there is none. */
export function threadBlockNew(instanceBytes: usize): ptr {
  return timerPageAlloc(instanceBytes);
}

export function threadBlockFree(block: ptr): void {
  timerPageFree(block, 0);
}

/** Runs `code(argument)` in a thread; returns 0 when it did not start. */
export function threadRun(_block: ptr, _instanceBytes: usize, code: ptr, argument: ptr): number {
  const attributes = threadCalloc(1, 256);
  if (attributes === 0) return 0;
  threadAttrInit(attributes);
  threadAttrStackSize(attributes, 8388608);
  const failed = threadCreate(attributes + 192, attributes, code, argument);
  if (failed === 0) threadDetach(mem.readUsize(attributes, 192));
  threadAttrDestroy(attributes);
  threadFree(attributes);
  return failed === 0 ? 1 : 0;
}
