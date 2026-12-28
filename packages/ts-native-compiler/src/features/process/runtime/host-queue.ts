/**
 * The descriptors that host-loop.ts waits for, in one descriptor that is ready when any of them is. The loop of this target gives
 * poll(2) the whole set at each wait, so the kernel has no queue of it: here an epoll keeps the same set.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_host_queue_c = foreign.lib("c");
const __ntsc_host_queue_malloc = __ntsc_host_queue_c.fn<(size: usize) => ptr>("malloc");
const __ntsc_host_queue_free = __ntsc_host_queue_c.fn<(address: ptr) => void>("free");
const __ntsc_host_queue_create = __ntsc_host_queue_c.fn<(flags: i32) => i32>("epoll_create1");
const __ntsc_host_queue_control = __ntsc_host_queue_c.fn<(queue: i32, what: i32, fd: i32, event: ptr) => i32>("epoll_ctl");
const __ntsc_host_queue_poll = __ntsc_host_queue_c.fn<(fds: ptr, count: usize, timeout: i32) => i32>("poll");

const __NTSC_HOST_EPOLL_CLOEXEC = 524288;
const __NTSC_HOST_EPOLL_ADD = 1;
const __NTSC_HOST_EPOLL_DELETE = 2;
const __NTSC_HOST_EPOLL_CHANGE = 3;

let __ntsc_host_queue = -1;

export function __ntsc_host_queue_open(): number {
  if (__ntsc_host_queue < 0) __ntsc_host_queue = __ntsc_host_queue_create(__NTSC_HOST_EPOLL_CLOEXEC);
  return __ntsc_host_queue;
}

/** Whether a turn must look at `fd` now: no, the queue itself says when it is ready. */
export function __ntsc_host_queue_watch(fd: number, readable: boolean, writable: boolean): boolean {
  // struct epoll_event: the events (the numbers of poll), and a word that nobody reads.
  const event = __ntsc_host_queue_malloc(16);
  mem.fill(event, 0, 16);
  mem.writeU32(event, 0, (readable ? 1 : 0) + (writable ? 4 : 0));
  // A closed descriptor that comes back with the same number is a new one for the kernel.
  if (!readable && !writable) __ntsc_host_queue_control(__ntsc_host_queue, __NTSC_HOST_EPOLL_DELETE, fd, event);
  else if (__ntsc_host_queue_control(__ntsc_host_queue, __NTSC_HOST_EPOLL_CHANGE, fd, event) !== 0) {
    __ntsc_host_queue_control(__ntsc_host_queue, __NTSC_HOST_EPOLL_ADD, fd, event);
  }
  __ntsc_host_queue_free(event);
  return false;
}

/** Whether a descriptor is ready now. */
export function __ntsc_host_queue_ready(): boolean {
  const entry = __ntsc_host_queue_malloc(8);
  mem.writeI32(entry, 0, __ntsc_host_queue);
  mem.writeI32(entry, 4, 1);
  const ready = __ntsc_host_queue_poll(entry, 1, 0);
  __ntsc_host_queue_free(entry);
  return ready > 0;
}
