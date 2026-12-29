/**
 * libc calls shared by the POSIX targets (macOS, Linux, Android). Imported only
 * by their platform files, so a target without these symbols never links them.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { stringFromByte } from "native:string";
import { __ntsc_array_push_native } from "native:ts";

const __ntsc_process_libc = foreign.lib("c");
const __ntsc_process_libc_exit = __ntsc_process_libc.fn<(code: i32) => void>("exit");
const __ntsc_process_libc_write = __ntsc_process_libc.fn<(fd: i32, text: utf8, length: usize) => isize>("write");
const __ntsc_process_libc_getpid = __ntsc_process_libc.fn<() => i32>("getpid");
const __ntsc_process_libc_getppid = __ntsc_process_libc.fn<() => i32>("getppid");
const __ntsc_process_libc_getrusage = __ntsc_process_libc.fn<(who: i32, usage: ptr) => i32>("getrusage");
const __ntsc_process_libc_getuid = __ntsc_process_libc.fn<() => u32>("getuid");
const __ntsc_process_libc_getgid = __ntsc_process_libc.fn<() => u32>("getgid");
const __ntsc_process_libc_getcwd = __ntsc_process_libc.fn<(buffer: ptr, size: usize) => ptr>("getcwd");
const __ntsc_process_libc_malloc = __ntsc_process_libc.fn<(size: usize) => ptr>("malloc");
const __ntsc_process_libc_free = __ntsc_process_libc.fn<(address: ptr) => void>("free");
const __ntsc_process_libc_poll = __ntsc_process_libc.fn<(fds: ptr, count: usize, timeoutMs: i32) => i32>("poll");
const __ntsc_process_libc_open = __ntsc_process_libc.fn<(path: utf8, flags: i32) => i32>("open");
const __ntsc_process_libc_read = __ntsc_process_libc.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
const __ntsc_process_libc_close = __ntsc_process_libc.fn<(fd: i32) => i32>("close");
const __ntsc_process_libc_chdir = __ntsc_process_libc.fn<(path: utf8) => i32>("chdir");
const __ntsc_process_libc_kill = __ntsc_process_libc.fn<(pid: i32, signal: i32) => i32>("kill");
const __ntsc_process_libc_clock_gettime = __ntsc_process_libc.fn<(clock: i32, time: ptr) => i32>("clock_gettime");

export function __ntsc_process_posix_exit(code: number): void {
  __ntsc_process_libc_exit(code);
}

/** Writes every byte of `text` (strings are UTF-8 bytes); returns false on error. */
export function __ntsc_process_posix_write(fd: number, text: string): boolean {
  let rest = text;
  while (rest.byteLength > 0) {
    const written = __ntsc_process_libc_write(fd, rest, rest.byteLength);
    if (written <= 0) return false;
    if (written >= rest.byteLength) return true;
    rest = rest.byteSlice(written);
  }
  return true;
}

export function __ntsc_process_posix_pid(): number {
  return __ntsc_process_libc_getpid();
}

/** The NUL-terminated byte string at `address`. */
export function __ntsc_process_c_string(address: ptr): string {
  let text = "";
  let offset = 0;
  while (true) {
    const byte = mem.readU8(address, offset);
    if (byte === 0) return text;
    text = text + stringFromByte(byte);
    offset += 1;
  }
}

export function __ntsc_process_posix_cwd(): string {
  const size = 4096;
  const buffer = __ntsc_process_libc_malloc(size);
  const result = __ntsc_process_libc_getcwd(buffer, size);
  const cwd = mem.addr(result) === 0 ? "" : __ntsc_process_c_string(buffer);
  __ntsc_process_libc_free(buffer);
  return cwd;
}

/** NUL-separated strings of a file such as /proc/self/cmdline. */
export function __ntsc_process_posix_read_strings(path: string): string[] {
  const out: string[] = [];
  const fd = __ntsc_process_libc_open(path, 0);
  if (fd < 0) return out;
  const size = 4096;
  const buffer = __ntsc_process_libc_malloc(size);
  let current = "";
  let pending = false;
  while (true) {
    const count = __ntsc_process_libc_read(fd, buffer, size);
    if (count <= 0) break;
    let index = 0;
    while (index < count) {
      const byte = mem.readU8(buffer, index);
      if (byte === 0) {
        __ntsc_array_push_native(out, current);
        current = "";
        pending = false;
      } else {
        current = current + stringFromByte(byte);
        pending = true;
      }
      index += 1;
    }
  }
  if (pending) __ntsc_array_push_native(out, current);
  __ntsc_process_libc_free(buffer);
  __ntsc_process_libc_close(fd);
  return out;
}

/** A NULL-terminated vector of C strings (argv/environ layout). */
export function __ntsc_process_posix_string_vector(vector: ptr, limit: number): string[] {
  const out: string[] = [];
  const word = mem.wordBytes();
  let index = 0;
  while (limit < 0 || index < limit) {
    const entry = mem.readUsize(vector, index * word);
    if (entry === 0) break;
    __ntsc_array_push_native(out, __ntsc_process_c_string(entry));
    index += 1;
  }
  return out;
}

/**
 * poll(2) over `fds` with the `events` masks; fills `revents` and returns the
 * number of ready descriptors (POLLIN 1, POLLOUT 4, POLLERR 8, POLLHUP 16 on
 * every POSIX target).
 */
export function __ntsc_process_posix_poll(fds: number[], events: number[], revents: number[], timeoutMs: number): number {
  const count = fds.length;
  const table = __ntsc_process_libc_malloc(count * 8 + 8);
  let index = 0;
  while (index < count) {
    mem.writeI32(table, index * 8, fds[index]!);
    mem.writeI16(table, index * 8 + 4, events[index]!);
    mem.writeI16(table, index * 8 + 6, 0);
    index += 1;
  }
  const ready = __ntsc_process_libc_poll(table, count, timeoutMs);
  index = 0;
  while (index < count) {
    revents[index] = ready > 0 ? mem.readI16(table, index * 8 + 6) : 0;
    index += 1;
  }
  __ntsc_process_libc_free(table);
  return ready;
}

/**
 * The loop's wait on top of poll(2): the ready descriptors of `fds` go to
 * `readyFds`/`readyEvents` in `fds` order, since poll(2) does not tell which one
 * became ready first. Returns how many.
 */
export function __ntsc_process_posix_poll_wait(fds: number[], events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number): number {
  const revents: number[] = [];
  let index = 0;
  while (index < fds.length) {
    __ntsc_array_push_native(revents, 0);
    index += 1;
  }
  if (__ntsc_process_posix_poll(fds, events, revents, timeoutMs) <= 0) return 0;
  index = 0;
  while (index < fds.length) {
    if (revents[index] !== 0) {
      __ntsc_array_push_native(readyFds, fds[index]!);
      __ntsc_array_push_native(readyEvents, revents[index]!);
    }
    index += 1;
  }
  return readyFds.length;
}

/** Milliseconds of `clock` (CLOCK_MONOTONIC differs per target). */
export function __ntsc_process_posix_clock_ms(clock: number): number {
  const time = __ntsc_process_libc_malloc(16);
  __ntsc_process_libc_clock_gettime(clock, time);
  const seconds = mem.readUsize(time, 0);
  const nanoseconds = mem.readUsize(time, mem.wordBytes());
  __ntsc_process_libc_free(time);
  return seconds * 1000 + nanoseconds / 1000000;
}

/** The real user id of the process (getuid(2)). */
export function __ntsc_process_posix_getuid(): number {
  return __ntsc_process_libc_getuid();
}

/** The real group id of the process (getgid(2)). */
export function __ntsc_process_posix_getgid(): number {
  return __ntsc_process_libc_getgid();
}

/** `clock` as [seconds, nanoseconds], exactly as clock_gettime reports (a millisecond double would lose the nanoseconds). */
export function __ntsc_process_posix_clock_parts(clock: number): number[] {
  const time = __ntsc_process_libc_malloc(16);
  __ntsc_process_libc_clock_gettime(clock, time);
  const parts: number[] = [];
  __ntsc_array_push_native(parts, mem.readUsize(time, 0));
  __ntsc_array_push_native(parts, mem.readUsize(time, mem.wordBytes()));
  __ntsc_process_libc_free(time);
  return parts;
}

/** chdir(2): 0, or -1 with errno set. */
export function __ntsc_process_posix_chdir(path: string): number {
  return __ntsc_process_libc_chdir(path);
}

/** kill(2): 0, or -1 with errno set. */
export function __ntsc_process_posix_kill(pid: number, signal: number): number {
  return __ntsc_process_libc_kill(pid, signal);
}

/** The process that started this one (getppid(2)). */
export function __ntsc_process_posix_ppid(): number {
  return __ntsc_process_libc_getppid();
}

/**
 * getrusage(2) of this process, in the order of the struct: the two times in microseconds, the largest resident size in kilobytes (`perKilobyte` is how many
 * of the system's units make one) and the 13 counters. `struct rusage`: two timeval of 16 bytes, then 14 longs; the C library may ask for more room.
 */
export function __ntsc_process_posix_usage(perKilobyte: number): number[] {
  const usage = __ntsc_process_libc_malloc(288);
  if (__ntsc_process_libc_getrusage(0, usage) !== 0) {
    __ntsc_process_libc_free(usage);
    throw new Error("native:process: o sistema não informou o uso do processo");
  }
  const values: number[] = [];
  __ntsc_array_push_native(values, mem.readUsize(usage, 0) * 1000000 + mem.readU32(usage, 8));
  __ntsc_array_push_native(values, mem.readUsize(usage, 16) * 1000000 + mem.readU32(usage, 24));
  __ntsc_array_push_native(values, Math.floor(mem.readUsize(usage, 32) / perKilobyte));
  for (let offset = 40; offset < 144; offset += 8) __ntsc_array_push_native(values, mem.readUsize(usage, offset));
  __ntsc_process_libc_free(usage);
  return values;
}

/** The resident set size in bytes on a Linux kernel: the second field of /proc/self/statm (pages) times `pageSize`. -1 when either is unknown. */
export function __ntsc_process_posix_statm_rss(pageSize: number): number {
  const lines = __ntsc_process_posix_read_strings("/proc/self/statm");
  if (lines.length === 0) return -1;
  const text = lines[0]!;
  let index = 0;
  while (index < text.byteLength && text.byteAt(index) !== 32) index += 1;
  index += 1;
  let pages = 0;
  let digits = 0;
  while (index < text.byteLength) {
    const digit = text.byteAt(index) - 48;
    if (digit < 0 || digit > 9) break;
    pages = pages * 10 + digit;
    digits += 1;
    index += 1;
  }
  return digits > 0 && pageSize > 0 ? pages * pageSize : -1;
}
