// The thread that sleeps until a timer of the app is due and then asks the window for a frame, where the timer runs. It makes no value:
// it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const timerSystem = foreign.lib("c");
const timerOnMain = timerSystem.fn<(queue: usize, given: usize, run: ptr) => void>("dispatch_async_f");
const timerTaken = timerSystem.fn<(semaphore: usize, until: usize) => usize>("dispatch_semaphore_wait");
const timerDue = foreign.indirect<() => i32>();

// What it is given: the function that waits, the queue of the main thread, what runs there, and the semaphore that says that a frame ran.
export const TIMER_WAIT = 0, TIMER_QUEUE = 8, TIMER_RUN = 16, TIMER_TAKEN = 24, TIMER_JOB = 32;
const FOREVER = -1;

export function ntuiTimerThread(job: usize): usize {
  while (timerDue(mem.readUsize(job, TIMER_WAIT)) > 0) {
    timerOnMain(mem.readUsize(job, TIMER_QUEUE), 0, mem.readUsize(job, TIMER_RUN));
    timerTaken(mem.readUsize(job, TIMER_TAKEN), FOREVER);
  }
  return 0;
}
abi.c(ntuiTimerThread);
