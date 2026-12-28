/**
 * The loop of index.ts in a program that a host runs (an app with a window, a library): there `main` came back, and the thread of the
 * program belongs to the host. A thread sleeps in the system until a watched descriptor is ready and then signals a timer, so the turn
 * of the loop runs where the callbacks of timers do, on the program's thread, and any host that serves timers serves sockets.
 * Woven only when a runtime watches descriptors (features/process/index.ts), which also calls the functions of this file from the ones
 * that queue work.
 */
import { foreign } from "native:ffi";
import type { i32, usize } from "native:ffi";
import { setInterval as __ntsc_host_loop_every, setTimeout as __ntsc_host_loop_later } from "native:timers";
import { __ntsc_host_queue_open, __ntsc_host_queue_ready, __ntsc_host_queue_watch } from "./host-queue.ts";
import {
  __ntsc_loop_poll_once,
  __ntsc_process_closing_alive,
  __ntsc_process_drain_jobs,
  __ntsc_process_immediates_alive,
  __ntsc_process_run_closing,
  __ntsc_process_run_immediates,
} from "./index.ts";
import { __ntsc_process_os_monotonic_ms } from "./platform.ts";
import "./host-wait.ts";

const __ntsc_host_loop_c = foreign.lib("c");
const __ntsc_host_loop_wait = __ntsc_host_loop_c.fn<(queue: usize, timer: usize) => i32>("ntsc_host_wait_start");
const __ntsc_host_loop_next = __ntsc_host_loop_c.fn<() => void>("ntsc_host_wait_next");
const __ntsc_host_loop_signal = __ntsc_host_loop_c.fn<(timer: usize) => void>("ntsc_timer_signal");

/** What a turn may take of a frame, in milliseconds: with more to do, it goes on after the host has had its thread. */
const __NTSC_HOST_LOOP_TURN = 4;

/** The timer that runs a turn; 0 until something is queued or watched. */
let __ntsc_host_loop_timer = 0;
let __ntsc_host_loop_asked = false;
let __ntsc_host_loop_turning = false;

function __ntsc_host_loop_start(): void {
  if (__ntsc_host_loop_timer !== 0) return;
  // The time never comes; ntsc_timer_signal runs it.
  __ntsc_host_loop_timer = __ntsc_host_loop_every(__ntsc_host_loop_turn, 2147483647).id;
  __ntsc_host_loop_wait(__ntsc_host_queue_open(), __ntsc_host_loop_timer);
}

/** Something was queued: a turn runs soon. Inside of a turn, that turn sees it. */
function __ntsc_host_loop_ask(): void {
  if (__ntsc_host_loop_turning || __ntsc_host_loop_asked) return;
  __ntsc_host_loop_asked = true;
  __ntsc_host_loop_start();
  __ntsc_host_loop_signal(__ntsc_host_loop_timer);
}

/**
 * What runs for `__ntsc_host_loop_ask` in a task (`TASK_FUNCTIONS` of features/threads/index.ts). A task that only reads a function with an
 * optional callback, as `randomBytes`, never comes here.
 */
export function __ntsc_host_loop_out(): void {
  throw new Error("[threads] a task queued work for the program's loop, and nothing runs that in a task: use the form of the function that returns the value");
}

/** What the loop waits for on `fd` changed. */
function __ntsc_host_loop_watch(fd: number, readable: boolean, writable: boolean): void {
  __ntsc_host_loop_start();
  if (__ntsc_host_queue_watch(fd, readable, writable)) __ntsc_host_loop_ask();
}

function __ntsc_host_loop_unwatch(fd: number): void {
  __ntsc_host_queue_watch(fd, false, false);
}

/** A turn of the loop, without its timers, which the host serves, and without waiting. */
function __ntsc_host_loop_turn(): void {
  __ntsc_host_loop_asked = false;
  __ntsc_host_loop_turning = true;
  const end = __ntsc_process_os_monotonic_ms() + __NTSC_HOST_LOOP_TURN;
  __ntsc_process_drain_jobs();
  let left = true;
  while (left && __ntsc_process_os_monotonic_ms() < end) {
    __ntsc_loop_poll_once(0);
    __ntsc_process_run_immediates();
    __ntsc_process_run_closing();
    left = __ntsc_process_immediates_alive + __ntsc_process_closing_alive > 0 || __ntsc_host_queue_ready();
  }
  __ntsc_host_loop_turning = false;
  // A signal from here would run in this same pass of the host over its timers.
  if (left) __ntsc_host_loop_later(__ntsc_host_loop_turn, 1);
  else __ntsc_host_loop_next();
}
