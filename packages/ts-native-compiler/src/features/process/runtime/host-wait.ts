/**
 * The thread of host-loop.ts: it sleeps until the queue has something, wakes the program through its timer and waits for the turn that
 * serves it, because until then the queue goes on saying that it is ready. It makes no value: it would race the collector.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc } from "../../timers/runtime/pages.ts";
import "../../timers/runtime/signal.ts";

"use raw";

const hostWaitC = foreign.lib("c");
const hostWaitPoll = hostWaitC.fn<(fds: ptr, count: usize, timeout: i32) => i32>("poll");
const hostWaitMutexInit = hostWaitC.fn<(mutex: ptr, attributes: ptr) => i32>("pthread_mutex_init");
const hostWaitCondInit = hostWaitC.fn<(cond: ptr, attributes: ptr) => i32>("pthread_cond_init");
const hostWaitLock = hostWaitC.fn<(mutex: ptr) => i32>("pthread_mutex_lock");
const hostWaitUnlock = hostWaitC.fn<(mutex: ptr) => i32>("pthread_mutex_unlock");
const hostWaitSleep = hostWaitC.fn<(cond: ptr, mutex: ptr) => i32>("pthread_cond_wait");
const hostWaitWake = hostWaitC.fn<(cond: ptr) => i32>("pthread_cond_signal");
const hostWaitCreate = hostWaitC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const hostWaitDetach = hostWaitC.fn<(thread: usize) => i32>("pthread_detach");
const hostWaitSignal = hostWaitC.fn<(timer: usize) => void>("ntsc_timer_signal");

const HOST_WAIT_MUTEX = 0;
const HOST_WAIT_COND = 64;
/** A struct pollfd: the queue, and what is asked of it (POLLIN). */
const HOST_WAIT_POLL = 128;
const HOST_WAIT_TIMER = 136;
/** 1 from the signal to the end of the turn. */
const HOST_WAIT_BUSY = 144;
const HOST_WAIT_THREAD = 152;
const HOST_WAIT_BYTES = 160;

let hostWaitBlock: usize = 0;

function ntsc_host_wait_main(block: ptr): ptr {
  while (hostWaitBlock !== 0) {
    // Less than one is a signal of the system that came in the middle.
    if (hostWaitPoll(block + HOST_WAIT_POLL, 1, -1) < 1) continue;
    hostWaitLock(block + HOST_WAIT_MUTEX);
    mem.writeU32(block, HOST_WAIT_BUSY, 1);
    hostWaitSignal(mem.readUsize(block, HOST_WAIT_TIMER));
    while (mem.readU32(block, HOST_WAIT_BUSY) !== 0) hostWaitSleep(block + HOST_WAIT_COND, block + HOST_WAIT_MUTEX);
    hostWaitUnlock(block + HOST_WAIT_MUTEX);
  }
  return 0;
}
abi.c(ntsc_host_wait_main);

/** Waits for `queue` from now on, and signals `timer`. 0 when there is no thread. */
function ntsc_host_wait_start(queue: usize, timer: usize): i32 {
  const block = timerPageAlloc(HOST_WAIT_BYTES);
  if (block === 0) return 0;
  hostWaitMutexInit(block + HOST_WAIT_MUTEX, 0);
  hostWaitCondInit(block + HOST_WAIT_COND, 0);
  mem.writeU32(block, HOST_WAIT_POLL, queue);
  mem.writeU32(block, HOST_WAIT_POLL + 4, 1);
  mem.writeUsize(block, HOST_WAIT_TIMER, timer);
  hostWaitBlock = block;
  if (hostWaitCreate(block + HOST_WAIT_THREAD, 0, foreign.addressOf(ntsc_host_wait_main), block) !== 0) return 0;
  hostWaitDetach(mem.readUsize(block, HOST_WAIT_THREAD));
  return 1;
}
abi.c(ntsc_host_wait_start);

/** A turn ended with nothing ready. */
function ntsc_host_wait_next(): void {
  const block = hostWaitBlock;
  hostWaitLock(block + HOST_WAIT_MUTEX);
  mem.writeU32(block, HOST_WAIT_BUSY, 0);
  hostWaitWake(block + HOST_WAIT_COND);
  hostWaitUnlock(block + HOST_WAIT_MUTEX);
}
abi.c(ntsc_host_wait_next);
