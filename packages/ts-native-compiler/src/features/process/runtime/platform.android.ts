/** native:process on Android: argv/environ from /proc/self (bionic is Linux here). */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_process_c_string,
  __ntsc_process_posix_clock_ms,
  __ntsc_process_posix_clock_parts,
  __ntsc_process_posix_cwd,
  __ntsc_process_posix_exit,
  __ntsc_process_posix_pid,
  __ntsc_process_posix_poll_wait,
  __ntsc_process_posix_read_strings,
  __ntsc_process_posix_write,
  __ntsc_process_posix_chdir,
} from "./posix.ts";

const __ntsc_process_android = foreign.lib("c");
const __ntsc_process_android_errno_address = __ntsc_process_android.fn<() => ptr>("__errno");
const __ntsc_process_android_malloc = __ntsc_process_android.fn<(size: number) => ptr>("malloc");
const __ntsc_process_android_free = __ntsc_process_android.fn<(address: ptr) => void>("free");
const __ntsc_process_android_uname = __ntsc_process_android.fn<(name: ptr) => number>("uname");

export const __ntsc_process_os_name = "android";
const __ntsc_process_android_monotonic_clock = 1;

export function __ntsc_process_os_argv(): string[] {
  return __ntsc_process_posix_read_strings("/proc/self/cmdline");
}

export function __ntsc_process_os_environ(): string[] {
  return __ntsc_process_posix_read_strings("/proc/self/environ");
}

/** utsname.machine: six 65-byte fields on Linux. */
export function __ntsc_process_os_machine(): string {
  const name = __ntsc_process_android_malloc(6 * 65);
  const machine = __ntsc_process_android_uname(name) === 0 ? __ntsc_process_c_string(mem.addr(name) + 4 * 65) : "";
  __ntsc_process_android_free(name);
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
  return mem.readI32(__ntsc_process_android_errno_address(), 0);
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
  return __ntsc_process_posix_clock_ms(__ntsc_process_android_monotonic_clock);
}

/** [seconds, nanoseconds] of CLOCK_MONOTONIC: the same clock_gettime call uptime already makes on this target. */
export function __ntsc_process_os_hrtime(): number[] {
  return __ntsc_process_posix_clock_parts(__ntsc_process_android_monotonic_clock);
}

function __ntsc_process_os_unsupported(): never {
  throw new Error("native:process: operação de sistema não implementada nesta plataforma");
}

// getuid/getgid are plain libc and the rss a /proc read, but this target has not run them: not implemented until it does.
export function __ntsc_process_os_getuid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_getgid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_rss(): number {
  return __ntsc_process_os_unsupported();
}

/** The signals this target has: none, and listening to one or sending one is an error. */
export const __ntsc_process_os_signals: readonly string[] = [];

export function __ntsc_process_os_kill(_pid: number, _signal: number): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_signals_open(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_signal_take(_signal: number): number {
  return -1;
}

export function __ntsc_process_os_signal_leave(_signal: number): void {}

export function __ntsc_process_os_signal_next(): number {
  return 0;
}

export function __ntsc_process_os_ppid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_usage(): number[] {
  return __ntsc_process_os_unsupported();
}
