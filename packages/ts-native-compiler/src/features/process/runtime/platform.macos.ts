/** native:process on macOS: argv/environ from the dyld accessors, Mach-O symbol spelling. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native } from "native:ts";
import {
  __ntsc_process_c_string,
  __ntsc_process_posix_clock_ms,
  __ntsc_process_posix_clock_parts,
  __ntsc_process_posix_cwd,
  __ntsc_process_posix_exit,
  __ntsc_process_posix_getgid,
  __ntsc_process_posix_getuid,
  __ntsc_process_posix_ppid,
  __ntsc_process_posix_usage,
  __ntsc_process_posix_kill,
  __ntsc_process_posix_pid,
  __ntsc_process_posix_string_vector,
  __ntsc_process_posix_write,
  __ntsc_process_posix_chdir,
} from "./posix.ts";
import "./signals.ts";

const __ntsc_process_darwin = foreign.lib("c");
const __ntsc_process_darwin_errno_address = __ntsc_process_darwin.fn<() => ptr>("___error");
// The assembler keeps names that start with '_': these are the Mach-O names of
// _NSGetArgc, _NSGetArgv, _NSGetEnviron and uname.
const __ntsc_process_darwin_argc = __ntsc_process_darwin.fn<() => ptr>("__NSGetArgc");
const __ntsc_process_darwin_argv = __ntsc_process_darwin.fn<() => ptr>("__NSGetArgv");
const __ntsc_process_darwin_environ = __ntsc_process_darwin.fn<() => ptr>("__NSGetEnviron");
const __ntsc_process_darwin_malloc = __ntsc_process_darwin.fn<(size: number) => ptr>("malloc");
const __ntsc_process_darwin_signals_open = __ntsc_process_darwin.fn<() => i32>("ntsc_process_signals_open");
const __ntsc_process_darwin_signal_take = __ntsc_process_darwin.fn<(signal: i32) => i32>("ntsc_process_signal_take");
const __ntsc_process_darwin_signal_leave = __ntsc_process_darwin.fn<(signal: i32) => void>("ntsc_process_signal_leave");
const __ntsc_process_darwin_signal_next = __ntsc_process_darwin.fn<() => i32>("ntsc_process_signal_next");
const __ntsc_process_darwin_free = __ntsc_process_darwin.fn<(address: ptr) => void>("free");
const __ntsc_process_darwin_uname = __ntsc_process_darwin.fn<(name: ptr) => number>("uname");
const __ntsc_process_darwin_proc_pidinfo = __ntsc_process_darwin.fn<(pid: i32, flavor: i32, argument: usize, buffer: ptr, size: i32) => i32>("proc_pidinfo");
const __ntsc_process_darwin_kqueue = __ntsc_process_darwin.fn<() => i32>("kqueue");
const __ntsc_process_darwin_kevent = __ntsc_process_darwin.fn<(queue: i32, changes: ptr, changeCount: i32, events: ptr, eventCount: i32, timeout: ptr) => i32>("kevent");

export const __ntsc_process_os_name = "darwin";
const __ntsc_process_darwin_monotonic_clock = 6;
// CLOCK_MONOTONIC_RAW: counts mach_absolute_time, so it has nanosecond resolution (CLOCK_MONOTONIC ticks in microseconds here).
const __ntsc_process_darwin_hrtime_clock = 4;

export function __ntsc_process_os_argv(): string[] {
  const count = mem.readI32(__ntsc_process_darwin_argc(), 0);
  return __ntsc_process_posix_string_vector(mem.readUsize(__ntsc_process_darwin_argv(), 0), count);
}

export function __ntsc_process_os_environ(): string[] {
  return __ntsc_process_posix_string_vector(mem.readUsize(__ntsc_process_darwin_environ(), 0), -1);
}

/** utsname.machine: five 256-byte fields on Darwin. */
export function __ntsc_process_os_machine(): string {
  const name = __ntsc_process_darwin_malloc(5 * 256);
  const machine = __ntsc_process_darwin_uname(name) === 0 ? __ntsc_process_c_string(mem.addr(name) + 4 * 256) : "";
  __ntsc_process_darwin_free(name);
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
  return mem.readI32(__ntsc_process_darwin_errno_address(), 0);
}

export function __ntsc_process_os_cwd(): string {
  return __ntsc_process_posix_cwd();
}

// The loop waits on a kqueue, as libuv does here: the kernel hands the events
// back in the order they became ready, so a FIN sent before another socket's
// data is seen first. struct kevent is 32 bytes on the 64-bit targets: ident 0,
// filter 8, flags 10, fflags 12, data 16, udata 24.
const __NTSC_DARWIN_KEVENT_SIZE = 32;
const __NTSC_DARWIN_EVFILT_READ = -1;
const __NTSC_DARWIN_EVFILT_WRITE = -2;
const __NTSC_DARWIN_EV_ADD = 1;
const __NTSC_DARWIN_EV_DELETE = 2;
const __NTSC_DARWIN_EV_RECEIPT = 64;
const __NTSC_DARWIN_EV_ERROR = 16384;
const __NTSC_DARWIN_EV_EOF = 32768;
const __NTSC_DARWIN_EV_ONESHOT = 16;
const __NTSC_DARWIN_EVFILT_PROC = -5;
const __NTSC_DARWIN_NOTE_EXIT = 2147483648;
let __ntsc_process_darwin_queue = -1;

export function __ntsc_process_darwin_queue_fd(): number {
  if (__ntsc_process_darwin_queue < 0) __ntsc_process_darwin_queue = __ntsc_process_darwin_kqueue();
  return __ntsc_process_darwin_queue;
}

function __ntsc_process_darwin_change(table: ptr, at: number, fd: number, filter: number, flags: number): void {
  const base = at * __NTSC_DARWIN_KEVENT_SIZE;
  mem.writeUsize(table, base, fd);
  mem.writeI16(table, base + 8, filter);
  mem.writeU16(table, base + 10, flags);
  mem.writeU32(table, base + 12, 0);
  mem.writeUsize(table, base + 16, 0);
  mem.writeUsize(table, base + 24, 0);
}

/**
 * Keeps the kqueue in step with the loop: `events` is the new interest of `fd`
 * (POLLIN 1, POLLOUT 4; 0 removes it), `previous` the registered one, -1 when
 * not known. The loop calls it before the descriptor is closed.
 */
export function __ntsc_process_os_watch(fd: number, events: number, previous: number): void {
  const table = __ntsc_process_darwin_malloc(2 * __NTSC_DARWIN_KEVENT_SIZE);
  let count = 0;
  let index = 0;
  while (index < 2) {
    const bit = index === 0 ? 1 : 4;
    const filter = bit === 1 ? __NTSC_DARWIN_EVFILT_READ : __NTSC_DARWIN_EVFILT_WRITE;
    const wanted = (events & bit) !== 0;
    const had = previous < 0 ? !wanted : (previous & bit) !== 0;
    if (wanted && (previous < 0 || !had)) {
      __ntsc_process_darwin_change(table, count, fd, filter, __NTSC_DARWIN_EV_ADD + __NTSC_DARWIN_EV_RECEIPT);
      count += 1;
    } else if (!wanted && had) {
      __ntsc_process_darwin_change(table, count, fd, filter, __NTSC_DARWIN_EV_DELETE + __NTSC_DARWIN_EV_RECEIPT);
      count += 1;
    }
    index += 1;
  }
  // EV_RECEIPT: every change answers in place (a filter that was not there is
  // ENOENT), without draining pending events.
  if (count > 0) __ntsc_process_darwin_kevent(__ntsc_process_darwin_queue_fd(), table, count, table, count, 0);
  __ntsc_process_darwin_free(table);
}

/**
 * Watches child `pid` for its end (EVFILT_PROC NOTE_EXIT, one shot): the wait
 * reports it as the descriptor -(pid + 2). False when the kernel will not (a
 * child that already ended): the loop then polls it.
 */
export function __ntsc_process_os_watch_child(pid: number): boolean {
  const table = __ntsc_process_darwin_malloc(__NTSC_DARWIN_KEVENT_SIZE);
  __ntsc_process_darwin_change(table, 0, pid, __NTSC_DARWIN_EVFILT_PROC, __NTSC_DARWIN_EV_ADD + __NTSC_DARWIN_EV_ONESHOT + __NTSC_DARWIN_EV_RECEIPT);
  mem.writeU32(table, 12, __NTSC_DARWIN_NOTE_EXIT);
  const answered = __ntsc_process_darwin_kevent(__ntsc_process_darwin_queue_fd(), table, 1, table, 1, 0);
  // EV_RECEIPT: the change answers in place, EV_ERROR with data 0 when it took.
  const ok = answered === 1 && mem.readUsize(table, 16) === 0;
  __ntsc_process_darwin_free(table);
  return ok;
}

/**
 * Waits up to `timeoutMs` (-1: no limit) and fills `readyFds`/`readyEvents`
 * (POLLIN 1, POLLOUT 4, POLLERR 8, POLLHUP 16) in the order the kernel made the
 * descriptors ready, one entry per descriptor. Returns how many.
 */
export function __ntsc_process_os_wait(fds: number[], _events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number): number {
  // Room for both filters of every descriptor and for child exits.
  const capacity = fds.length * 2 + 16;
  const table = __ntsc_process_darwin_malloc(capacity * __NTSC_DARWIN_KEVENT_SIZE);
  let timeout: ptr = 0;
  if (timeoutMs >= 0) {
    timeout = __ntsc_process_darwin_malloc(16);
    mem.writeUsize(timeout, 0, Math.floor(timeoutMs / 1000));
    mem.writeUsize(timeout, 8, (timeoutMs % 1000) * 1000000);
  }
  const ready = __ntsc_process_darwin_kevent(__ntsc_process_darwin_queue_fd(), 0, 0, table, capacity, timeout);
  let index = 0;
  while (index < ready) {
    const base = index * __NTSC_DARWIN_KEVENT_SIZE;
    const fd = mem.readUsize(table, base);
    const filter = mem.readI16(table, base + 8);
    const flags = mem.readU16(table, base + 10);
    if (filter === __NTSC_DARWIN_EVFILT_PROC) {
      __ntsc_array_push_native(readyFds, -(fd + 2));
      __ntsc_array_push_native(readyEvents, 1);
      index += 1;
      continue;
    }
    // Like Darwin's own poll(2), which sits on kqueue: EOF reads as POLLHUP.
    let happened = filter === __NTSC_DARWIN_EVFILT_READ ? 1 : filter === __NTSC_DARWIN_EVFILT_WRITE ? 4 : 0;
    if ((flags & __NTSC_DARWIN_EV_ERROR) !== 0) happened = happened | 8;
    if ((flags & __NTSC_DARWIN_EV_EOF) !== 0) happened = happened | 16;
    let at = 0;
    while (at < readyFds.length && readyFds[at] !== fd) at += 1;
    if (at < readyFds.length) readyEvents[at] = readyEvents[at]! | happened;
    else {
      __ntsc_array_push_native(readyFds, fd);
      __ntsc_array_push_native(readyEvents, happened);
    }
    index += 1;
  }
  __ntsc_process_darwin_free(table);
  if (timeoutMs >= 0) __ntsc_process_darwin_free(timeout);
  return readyFds.length;
}

export function __ntsc_process_os_monotonic_ms(): number {
  return __ntsc_process_posix_clock_ms(__ntsc_process_darwin_monotonic_clock);
}

export function __ntsc_process_os_getuid(): number {
  return __ntsc_process_posix_getuid();
}

export function __ntsc_process_os_getgid(): number {
  return __ntsc_process_posix_getgid();
}

/** [seconds, nanoseconds] of CLOCK_MONOTONIC_RAW, the clock with nanosecond resolution on Darwin. */
export function __ntsc_process_os_hrtime(): number[] {
  return __ntsc_process_posix_clock_parts(__ntsc_process_darwin_hrtime_clock);
}

/**
 * The resident set size in bytes, from proc_pidinfo(PROC_PIDTASKINFO = 4): struct
 * proc_taskinfo is 96 bytes, pti_resident_size at 8. -1 when the kernel refuses.
 */
export function __ntsc_process_os_rss(): number {
  const info = __ntsc_process_darwin_malloc(96);
  const written = __ntsc_process_darwin_proc_pidinfo(__ntsc_process_posix_pid(), 4, 0, info, 96);
  const resident = written === 96 ? mem.readUsize(info, 8) : -1;
  __ntsc_process_darwin_free(info);
  return resident;
}

/** The signals of macOS in the order of their numbers, which start at 1. */
export const __ntsc_process_os_signals: readonly string[] = [
  "SIGHUP", "SIGINT", "SIGQUIT", "SIGILL", "SIGTRAP", "SIGABRT", "SIGEMT", "SIGFPE", "SIGKILL", "SIGBUS", "SIGSEGV", "SIGSYS", "SIGPIPE", "SIGALRM", "SIGTERM", "SIGURG",
  "SIGSTOP", "SIGTSTP", "SIGCONT", "SIGCHLD", "SIGTTIN", "SIGTTOU", "SIGIO", "SIGXCPU", "SIGXFSZ", "SIGVTALRM", "SIGPROF", "SIGWINCH", "SIGINFO", "SIGUSR1", "SIGUSR2",
];

/** kill(2): 0, or -1 with errno set. */
export function __ntsc_process_os_kill(pid: number, signal: number): number {
  return __ntsc_process_posix_kill(pid, signal);
}

export function __ntsc_process_os_signals_open(): number {
  return __ntsc_process_darwin_signals_open();
}

export function __ntsc_process_os_signal_take(signal: number): number {
  return __ntsc_process_darwin_signal_take(signal);
}

export function __ntsc_process_os_signal_leave(signal: number): void {
  __ntsc_process_darwin_signal_leave(signal);
}

export function __ntsc_process_os_signal_next(): number {
  return __ntsc_process_darwin_signal_next();
}

export function __ntsc_process_os_ppid(): number {
  return __ntsc_process_posix_ppid();
}

/** Darwin counts the resident size in bytes. */
export function __ntsc_process_os_usage(): number[] {
  return __ntsc_process_posix_usage(1024);
}
