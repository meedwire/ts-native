/** The descriptors that host-loop.ts waits for: the kqueue of the loop itself, which is ready when any of them is. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_process_darwin_queue_fd } from "./platform.macos.ts";

const __ntsc_host_queue_c = foreign.lib("c");
const __ntsc_host_queue_malloc = __ntsc_host_queue_c.fn<(size: usize) => ptr>("malloc");
const __ntsc_host_queue_free = __ntsc_host_queue_c.fn<(address: ptr) => void>("free");
const __ntsc_host_queue_poll = __ntsc_host_queue_c.fn<(fds: ptr, count: usize, timeout: i32) => i32>("poll");

export function __ntsc_host_queue_open(): number {
  return __ntsc_process_darwin_queue_fd();
}

/** Whether a turn must look at `fd` now: no, the loop already told the queue, which says when it is ready. */
export function __ntsc_host_queue_watch(_fd: number, _readable: boolean, _writable: boolean): boolean {
  return false;
}

/** Whether the queue has something. After an event it still says so, until a wait finds nothing. */
export function __ntsc_host_queue_ready(): boolean {
  const entry = __ntsc_host_queue_malloc(8);
  mem.writeI32(entry, 0, __ntsc_process_darwin_queue_fd());
  mem.writeI32(entry, 4, 1);
  const ready = __ntsc_host_queue_poll(entry, 1, 0);
  __ntsc_host_queue_free(entry);
  return ready > 0;
}
