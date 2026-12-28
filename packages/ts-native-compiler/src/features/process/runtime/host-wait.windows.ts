/**
 * The thread of host-loop.ts on Windows: it sleeps until a socket sets the event (host-queue.windows.ts) and wakes the program through
 * its timer. The event goes back by itself, so there is no turn to wait for. It makes no value: it would race the collector.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc } from "../../timers/runtime/pages.ts";
import "../../timers/runtime/signal.ts";

"use raw";

const hostWaitC = foreign.lib("c");
const hostWaitCreate = hostWaitC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const hostWaitDetach = hostWaitC.fn<(thread: usize) => i32>("pthread_detach");
const hostWaitSignal = hostWaitC.fn<(timer: usize) => void>("ntsc_timer_signal");
const hostWaitEvent = foreign.lib("kernel32").fn<(event: usize, ms: u32) => u32>("WaitForSingleObject");

const HOST_WAIT_EVENT = 0;
const HOST_WAIT_TIMER = 8;
const HOST_WAIT_THREAD = 16;
const HOST_WAIT_BYTES = 24;

function ntsc_host_wait_main(block: ptr): ptr {
  while (hostWaitEvent(mem.readUsize(block, HOST_WAIT_EVENT), 0xffffffff) === 0) hostWaitSignal(mem.readUsize(block, HOST_WAIT_TIMER));
  return 0;
}
abi.c(ntsc_host_wait_main);

/** Waits for `event` from now on, and signals `timer`. 0 when there is no thread. */
function ntsc_host_wait_start(event: usize, timer: usize): i32 {
  const block = timerPageAlloc(HOST_WAIT_BYTES);
  if (block === 0) return 0;
  mem.writeUsize(block, HOST_WAIT_EVENT, event);
  mem.writeUsize(block, HOST_WAIT_TIMER, timer);
  if (hostWaitCreate(block + HOST_WAIT_THREAD, 0, foreign.addressOf(ntsc_host_wait_main), block) !== 0) return 0;
  hostWaitDetach(mem.readUsize(block, HOST_WAIT_THREAD));
  return 1;
}
abi.c(ntsc_host_wait_start);

function ntsc_host_wait_next(): void {}
abi.c(ntsc_host_wait_next);
