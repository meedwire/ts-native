/**
 * Another thread wakes the program through a timer. Apart from kernel.ts so
 * that only a runtime with threads of its own (features/web, features/fs) carries it.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { ensureInit, findLocked, readyPush, OFF_COND, OFF_MUTEX, OFF_READY_HEAD, OFF_READY_LEN, OFF_READY_PTR, READY_ENTRY_SIZE } from "./kernel.ts";

"use raw";

const signalC = foreign.lib("c");
const signalLock = signalC.fn<(mutex: ptr) => i32>("pthread_mutex_lock");
const signalUnlock = signalC.fn<(mutex: ptr) => i32>("pthread_mutex_unlock");
const signalBroadcast = signalC.fn<(cond: ptr) => i32>("pthread_cond_broadcast");

/** 1 when the timer already waits for its turn. Few are ready at a time. */
function signalWaits(cb: ptr, id: usize): i32 {
  const ring = mem.readUsize(cb, OFF_READY_PTR);
  const end = mem.readUsize(cb, OFF_READY_LEN);
  let at = mem.readUsize(cb, OFF_READY_HEAD);
  while (at < end) {
    if (mem.readUsize(ring, at * READY_ENTRY_SIZE) === id) return 1;
    at = at + 1;
  }
  return 0;
}

/**
 * The callback of repeating timer `id` runs on the program's thread as soon as
 * it can, by the same path as an elapsed timer, so every loop and host that
 * waits for timers wakes up for it. Signals sent before that callback runs are
 * one call.
 */
function ntsc_timer_signal(id: usize): void {
  const cb = ensureInit();
  signalLock(cb + OFF_MUTEX);
  const timer = findLocked(cb, id);
  if (timer !== 0 && mem.readU32(timer, 44) !== 0 && signalWaits(cb, id) === 0) {
    readyPush(cb, id);
    signalBroadcast(cb + OFF_COND);
  }
  signalUnlock(cb + OFF_MUTEX);
}
abi.c(ntsc_timer_signal);
