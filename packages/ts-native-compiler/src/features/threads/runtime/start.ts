/**
 * The memory and the start of a thread. Its block is THREAD_BLOCK bytes aligned
 * to THREAD_BLOCK: the instance at the base, a page nobody may touch, and the
 * stack above, so the stack pointer with its low bits cleared is the instance.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc, timerPageFree } from "../../timers/runtime/pages.ts";

"use raw";

const threadStartC = foreign.lib("c");
const threadCalloc = threadStartC.fn<(count: usize, size: usize) => ptr>("calloc");
const threadFree = threadStartC.fn<(address: ptr) => void>("free");
const threadProtect = threadStartC.fn<(address: ptr, bytes: usize, protection: i32) => i32>("mprotect");
const threadAttrInit = threadStartC.fn<(attributes: ptr) => i32>("pthread_attr_init");
const threadAttrDestroy = threadStartC.fn<(attributes: ptr) => i32>("pthread_attr_destroy");
const threadAttrStack = threadStartC.fn<(attributes: ptr, base: ptr, bytes: usize) => i32>("pthread_attr_setstack");
const threadCreate = threadStartC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const threadDetach = threadStartC.fn<(thread: usize) => i32>("pthread_detach");

// The same number as INSTANCE_ALIGNMENT of ts-native-asm/thread-instance.
const THREAD_BLOCK = 8388608;
const THREAD_PAGE = 16384;

/** Zeroed memory for a thread; 0 when there is none. */
export function threadBlockNew(_instanceBytes: usize): ptr {
  const wide = timerPageAlloc(THREAD_BLOCK * 2);
  if (wide === 0) return 0;
  const past = wide % THREAD_BLOCK;
  const before = past === 0 ? 0 : THREAD_BLOCK - past;
  if (before !== 0) timerPageFree(wide, before);
  timerPageFree(wide + before + THREAD_BLOCK, THREAD_BLOCK - before);
  return wide + before;
}

export function threadBlockFree(block: ptr): void {
  timerPageFree(block, THREAD_BLOCK);
}

/** Runs `code(argument)` in a thread on `block`; returns 0 when it did not start. */
export function threadRun(block: ptr, instanceBytes: usize, code: ptr, argument: ptr): number {
  const guard = block + instanceBytes + THREAD_PAGE - 1 - ((instanceBytes + THREAD_PAGE - 1) % THREAD_PAGE);
  threadProtect(guard, THREAD_PAGE, 0);
  // A pthread_attr_t is at most 64 bytes; the thread's id goes after it.
  const attributes = threadCalloc(1, 256);
  if (attributes === 0) return 0;
  threadAttrInit(attributes);
  const stack = guard + THREAD_PAGE;
  // The last page stays out: the first stack pointer must be inside the block.
  const failed = threadAttrStack(attributes, stack, block + THREAD_BLOCK - THREAD_PAGE - stack) !== 0
    ? 1
    : threadCreate(attributes + 192, attributes, code, argument);
  if (failed === 0) threadDetach(mem.readUsize(attributes, 192));
  threadAttrDestroy(attributes);
  threadFree(attributes);
  return failed === 0 ? 1 : 0;
}
