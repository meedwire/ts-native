/**
 * The program's side of read-posix.ts: `readFile` with a callback reads in a
 * thread, so that a big file or a pipe nobody writes to does not hold the loop. A
 * small file is read at once: the thread would take longer than the read. Woven
 * only when a source says `readFile`; the fs runtime reaches it through the weak
 * hook __ntsc_fs_hook_read_file.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_buffer_unfilled, __ntsc_buffer_view_address } from "native:buffer";
import type { Buffer } from "native:buffer";
import { __ntsc_string_data_address_native } from "native:ts";
import { clearInterval as __ntsc_fs_read_clear, setInterval as __ntsc_fs_read_every } from "native:timers";
import { __ntsc_fs_os_stat } from "./fs-os.ts";
import "./read-thread.ts";

const __ntsc_fs_read_c = foreign.lib("c");
const __ntsc_fs_read_new = __ntsc_fs_read_c.fn<(fd: i32, flags: i32, timer: usize, room: usize, size: usize, pathBytes: usize) => ptr>("ntsc_fs_read_new");
const __ntsc_fs_read_path = __ntsc_fs_read_c.fn<(job: ptr) => ptr>("ntsc_fs_read_path");
const __ntsc_fs_read_start = __ntsc_fs_read_c.fn<(job: ptr) => void>("ntsc_fs_read_start");
const __ntsc_fs_read_done = __ntsc_fs_read_c.fn<(job: ptr) => i32>("ntsc_fs_read_done");
const __ntsc_fs_read_failed = __ntsc_fs_read_c.fn<(job: ptr) => i32>("ntsc_fs_read_failed");
const __ntsc_fs_read_opened = __ntsc_fs_read_c.fn<(job: ptr) => i32>("ntsc_fs_read_opened");
const __ntsc_fs_read_filled = __ntsc_fs_read_c.fn<(job: ptr) => usize>("ntsc_fs_read_filled");
const __ntsc_fs_read_bytes = __ntsc_fs_read_c.fn<(job: ptr) => ptr>("ntsc_fs_read_bytes");
const __ntsc_fs_read_length = __ntsc_fs_read_c.fn<(job: ptr) => usize>("ntsc_fs_read_length");
const __ntsc_fs_read_free = __ntsc_fs_read_c.fn<(job: ptr) => void>("ntsc_fs_read_free");

/** `failed` is a negative errno, or 0; `opened` says whether it was the read that failed. */
type __NtscFsReadEnd = (failed: number, opened: boolean, data: Buffer) => void;

/** Up to here the read takes less than waking a thread and being woken by it. */
const __NTSC_FS_SMALL = 65536;
/** At once, like libuv's threads. */
const __NTSC_FS_READS = 4;
let __ntsc_fs_reads_now = 0;
/** The jobs that wait for a thread, from `__ntsc_fs_reads_next` on. */
let __ntsc_fs_reads_waiting: number[] = [];
let __ntsc_fs_reads_next = 0;

function __ntsc_fs_read_go(): void {
  while (__ntsc_fs_reads_now < __NTSC_FS_READS && __ntsc_fs_reads_next < __ntsc_fs_reads_waiting.length) {
    __ntsc_fs_reads_now += 1;
    __ntsc_fs_reads_next += 1;
    __ntsc_fs_read_start(__ntsc_fs_reads_waiting[__ntsc_fs_reads_next - 1]!);
  }
  if (__ntsc_fs_reads_next === __ntsc_fs_reads_waiting.length) {
    __ntsc_fs_reads_waiting = [];
    __ntsc_fs_reads_next = 0;
  }
}

/** What was read: the bytes in the program's own room, and the ones that did not fit in it. */
function __ntsc_fs_read_data(job: number, room: Buffer): Buffer {
  const filled = __ntsc_fs_read_filled(job), more = __ntsc_fs_read_length(job);
  if (more === 0) return filled === room.length ? room : room.subarray(0, filled);
  const data = __ntsc_buffer_unfilled(filled + more), address = __ntsc_buffer_view_address(data);
  if (filled > 0) mem.copy(address, __ntsc_buffer_view_address(room), filled);
  mem.copy(address + filled, mem.addr(__ntsc_fs_read_bytes(job)), more);
  return data;
}

/** Reads `path` (or `fd`, when it is not -1) and calls `end` in a later turn: -1. Else the caller is to read it (it is small, is not there, or there is no job to be had): its size, or 0. */
export function __ntsc_fs_read_file(path: string, fd: number, flags: number, end: __NtscFsReadEnd): number {
  const about = __ntsc_fs_os_stat(path, true, fd);
  if (about.length < 2) return 0;
  // 32768: a regular file, which says its size.
  const regular = (about[1]! & 61440) === 32768, size = regular ? about[8]! : 0;
  if (regular && size <= __NTSC_FS_SMALL) return size;
  let job = 0;
  // The thread writes in it: held by the callback below until then.
  const room = __ntsc_buffer_unfilled(size);
  // The time never comes: the thread signals the timer, which also keeps the process alive until then.
  const timer = __ntsc_fs_read_every((): void => {
    if (__ntsc_fs_read_done(job) === 0) return;
    __ntsc_fs_read_clear(timer);
    const failed = __ntsc_fs_read_failed(job), opened = __ntsc_fs_read_opened(job) !== 0;
    const data = __ntsc_fs_read_data(job, room);
    __ntsc_fs_read_free(job);
    __ntsc_fs_reads_now -= 1;
    __ntsc_fs_read_go();
    end(-failed, opened, data);
  }, 2147483647);
  job = mem.addr(__ntsc_fs_read_new(fd, flags, timer.id, __ntsc_buffer_view_address(room), size, path.byteLength));
  if (job === 0) {
    __ntsc_fs_read_clear(timer);
    return size;
  }
  if (path.byteLength > 0) mem.copy(__ntsc_fs_read_path(job), __ntsc_string_data_address_native(path), path.byteLength);
  __ntsc_fs_reads_waiting.push(job);
  __ntsc_fs_read_go();
  return -1;
}
