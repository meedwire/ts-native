/**
 * The sockets that host-loop.ts waits for, on Windows: one event of the system that every watched socket sets. It is set once for each
 * thing that happens, not while a socket is ready, so a turn looks at the sockets until none is, and again when what is watched changes.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize } from "native:ffi";
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_loop_events, __ntsc_loop_fds } from "./index.ts";
import { __ntsc_process_os_wait } from "./platform.ts";

const __ntsc_host_queue_event_new = foreign.lib("kernel32").fn<(security: ptr, manual: i32, set: i32, name: ptr) => usize>("CreateEventW");
const __ntsc_host_queue_select = foreign.lib("ws2_32").fn<(fd: isize, event: usize, what: i32) => i32>("WSAEventSelect");

/** FD_READ, FD_ACCEPT and FD_CLOSE; FD_WRITE and FD_CONNECT. */
const __NTSC_HOST_FD_READABLE = 41;
const __NTSC_HOST_FD_WRITABLE = 18;

let __ntsc_host_queue = 0;

export function __ntsc_host_queue_open(): number {
  if (__ntsc_host_queue === 0) __ntsc_host_queue = __ntsc_host_queue_event_new(0, 0, 0, 0);
  return __ntsc_host_queue;
}

/** Whether a turn must look at `fd` now: what already happened to it does not set the event again. */
export function __ntsc_host_queue_watch(fd: number, readable: boolean, writable: boolean): boolean {
  __ntsc_host_queue_select(fd, __ntsc_host_queue, (readable ? __NTSC_HOST_FD_READABLE : 0) + (writable ? __NTSC_HOST_FD_WRITABLE : 0));
  return readable || writable;
}

/** Whether a socket is ready now. */
export function __ntsc_host_queue_ready(): boolean {
  const fds: number[] = [];
  const events: number[] = [];
  let index = 0;
  while (index < __ntsc_loop_fds.length) {
    if (__ntsc_loop_fds[index]! >= 0 && __ntsc_loop_events[index]! !== 0) {
      __ntsc_array_push_native(fds, __ntsc_loop_fds[index]!);
      __ntsc_array_push_native(events, __ntsc_loop_events[index]!);
    }
    index += 1;
  }
  return fds.length > 0 && __ntsc_process_os_wait(fds, events, [], [], 0) > 0;
}
