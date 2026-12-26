/** native:process on Linux: argv/environ from /proc/self. */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_process_c_string,
  __ntsc_process_posix_clock_ms,
  __ntsc_process_posix_clock_parts,
  __ntsc_process_posix_cwd,
  __ntsc_process_posix_exit,
  __ntsc_process_posix_getgid,
  __ntsc_process_posix_getuid,
  __ntsc_process_posix_pid,
  __ntsc_process_posix_poll_wait,
  __ntsc_process_posix_read_strings,
  __ntsc_process_posix_write,
  __ntsc_process_posix_chdir,
} from "./posix.ts";

const __ntsc_process_linux = foreign.lib("c");
const __ntsc_process_linux_errno_address = __ntsc_process_linux.fn<() => ptr>("__errno_location");
const __ntsc_process_linux_malloc = __ntsc_process_linux.fn<(size: number) => ptr>("malloc");
const __ntsc_process_linux_free = __ntsc_process_linux.fn<(address: ptr) => void>("free");
const __ntsc_process_linux_sysconf = __ntsc_process_linux.fn<(name: number) => number>("sysconf");
const __ntsc_process_linux_uname = __ntsc_process_linux.fn<(name: ptr) => number>("uname");

export const __ntsc_process_os_name = "linux";
const __ntsc_process_linux_monotonic_clock = 1;

export function __ntsc_process_os_argv(): string[] {
  return __ntsc_process_posix_read_strings("/proc/self/cmdline");
}

export function __ntsc_process_os_environ(): string[] {
  return __ntsc_process_posix_read_strings("/proc/self/environ");
}

/** utsname.machine: six 65-byte fields on Linux. */
export function __ntsc_process_os_machine(): string {
  const name = __ntsc_process_linux_malloc(6 * 65);
  const machine = __ntsc_process_linux_uname(name) === 0 ? __ntsc_process_c_string(mem.addr(name) + 4 * 65) : "";
  __ntsc_process_linux_free(name);
  return machine;
}

export function __ntsc_process_os_exit(code: number): void {
  __ntsc_process_posix_exit(code);
}

export function __ntsc_process_os_write(fd: number, text: string): boolean {
  return __ntsc_process_posix_write(fd, text);
}

export function __ntsc_process_os_pid(): number {
  return __ntsc_process_posix_pid();
}

export function __ntsc_process_os_chdir(path: string): number {
  return __ntsc_process_posix_chdir(path);
}

export function __ntsc_process_os_errno(): number {
  return mem.readI32(__ntsc_process_linux_errno_address(), 0);
}

export function __ntsc_process_os_cwd(): string {
  return __ntsc_process_posix_cwd();
}

/** The kernel keeps no registration on this target: poll(2) gets the whole set at each wait. */
export function __ntsc_process_os_watch_child(_pid: number): boolean {
  return false;
}

export function __ntsc_process_os_watch(_fd: number, _events: number, _previous: number): void {}

export function __ntsc_process_os_wait(fds: number[], events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number): number {
  return __ntsc_process_posix_poll_wait(fds, events, readyFds, readyEvents, timeoutMs);
}

export function __ntsc_process_os_monotonic_ms(): number {
  return __ntsc_process_posix_clock_ms(__ntsc_process_linux_monotonic_clock);
}

export function __ntsc_process_os_getuid(): number {
  return __ntsc_process_posix_getuid();
}

export function __ntsc_process_os_getgid(): number {
  return __ntsc_process_posix_getgid();
}

/** [seconds, nanoseconds] of CLOCK_MONOTONIC. */
export function __ntsc_process_os_hrtime(): number[] {
  return __ntsc_process_posix_clock_parts(__ntsc_process_linux_monotonic_clock);
}

const __NTSC_PROCESS_LINUX_SC_PAGESIZE = 30;

/** The resident set size in bytes: the second field of /proc/self/statm (pages) times the page size. -1 when /proc is unreadable. */
export function __ntsc_process_os_rss(): number {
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
  const pageSize = __ntsc_process_linux_sysconf(__NTSC_PROCESS_LINUX_SC_PAGESIZE);
  return digits > 0 && pageSize > 0 ? pages * pageSize : -1;
}
