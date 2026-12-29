/** native:process on Android: argv from /proc/self (bionic is Linux here), environ from the C library. */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, utf8 } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_process_c_string,
  __ntsc_process_posix_clock_ms,
  __ntsc_process_posix_clock_parts,
  __ntsc_process_posix_cwd,
  __ntsc_process_posix_exit,
  __ntsc_process_posix_pid,
  __ntsc_process_posix_poll_wait,
  __ntsc_process_posix_getgid,
  __ntsc_process_posix_getuid,
  __ntsc_process_posix_ppid,
  __ntsc_process_posix_read_strings,
  __ntsc_process_posix_statm_rss,
  __ntsc_process_posix_string_vector,
  __ntsc_process_posix_write,
  __ntsc_process_posix_chdir,
} from "./posix.ts";

const __ntsc_process_android = foreign.lib("c");
const __ntsc_process_android_errno_address = __ntsc_process_android.fn<() => ptr>("__errno");
const __ntsc_process_android_malloc = __ntsc_process_android.fn<(size: number) => ptr>("malloc");
const __ntsc_process_android_free = __ntsc_process_android.fn<(address: ptr) => void>("free");
const __ntsc_process_android_uname = __ntsc_process_android.fn<(name: ptr) => number>("uname");
// Android runs with pages of 4 or of 16 KB: the size is always asked.
const __ntsc_process_android_page_size = __ntsc_process_android.fn<() => i32>("getpagesize");
const __ntsc_process_android_signal = __ntsc_process_android.fn<(signal: i32, run: ptr) => ptr>("signal");
const __ntsc_process_android_symbol = __ntsc_process_android.fn<(library: isize, name: utf8) => ptr>("dlsym");

export const __ntsc_process_os_name = "android";
const __ntsc_process_android_monotonic_clock = 1;

export function __ntsc_process_os_argv(): string[] {
  return __ntsc_process_posix_read_strings("/proc/self/cmdline");
}

export function __ntsc_process_os_environ(): string[] {
  // An app is a library, opened in a process that others prepared: /proc/self/environ has only what the process was born with, and not what was set
  // since. The name for "any library already open" is 0 with words of 64 bits and -1 with words of 32.
  const variables = __ntsc_process_android_symbol(mem.wordBytes() === 8 ? 0 : -1, "environ");
  if (mem.addr(variables) === 0) return __ntsc_process_posix_read_strings("/proc/self/environ");
  return __ntsc_process_posix_string_vector(mem.readUsize(variables, 0), -1);
}

/** utsname.machine: six 65-byte fields on Linux. */
export function __ntsc_process_os_machine(): string {
  const name = __ntsc_process_android_malloc(6 * 65);
  const machine = __ntsc_process_android_uname(name) === 0 ? __ntsc_process_c_string(mem.addr(name) + 4 * 65) : "";
  __ntsc_process_android_free(name);
  return machine;
}

export function __ntsc_process_os_exit(code: number): void {
  // `exit` runs what the program left for its end, and then takes apart the libraries of the system while the threads that draw an app still use
  // them: one of those aborts, and it would count as a crash. An abort (6) from here on only ends the process, by `_exit` itself: no code of the
  // program runs in a thread that is not its own.
  if (__ntsc_process_android_log_write() !== 0) __ntsc_process_android_signal(6, __ntsc_process_android_symbol(mem.wordBytes() === 8 ? 0 : -1, "_exit"));
  __ntsc_process_posix_exit(code);
}

const __ntsc_process_android_log = foreign.indirect<(priority: i32, tag: utf8, text: utf8) => i32>();

/** Where the log of the system is written; 0 in a program of the shell. */
function __ntsc_process_android_log_write(): number { return mem.addr(__ntsc_process_android_symbol(mem.wordBytes() === 8 ? 0 : -1, "__android_log_write")); }

export function __ntsc_process_os_write(fd: number, text: string): boolean {
  // What an app writes in its error output goes nowhere on Android, and one that ends by an error would end in silence: the log of the system has it
  // too. An app is linked to the library of the log; a program of the shell is not, and has a terminal.
  const log = fd === 2 ? __ntsc_process_android_log_write() : 0;
  if (log !== 0) __ntsc_process_android_log(log, 6, "ts-native", text);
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

export function __ntsc_process_os_getuid(): number {
  return __ntsc_process_posix_getuid();
}

export function __ntsc_process_os_getgid(): number {
  return __ntsc_process_posix_getgid();
}

/** The resident set size in bytes. -1 when /proc is unreadable. */
export function __ntsc_process_os_rss(): number {
  return __ntsc_process_posix_statm_rss(__ntsc_process_android_page_size());
}

function __ntsc_process_os_unsupported(): never {
  throw new Error("native:process: operação de sistema não implementada nesta plataforma");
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
  return __ntsc_process_posix_ppid();
}

/** The struct of getrusage(2) changes with the size of a long, and this target has both: not here until each one runs. */
export function __ntsc_process_os_usage(): number[] {
  return __ntsc_process_os_unsupported();
}
