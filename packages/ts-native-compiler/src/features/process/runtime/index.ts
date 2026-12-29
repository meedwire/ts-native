/**
 * native:process — Node's `process` for executables, and the event loop that
 * runs after the program's top-level code with Node's order: process.nextTick
 * jobs, then promise continuations, after the top-level code and after every
 * callback; timers; and the I/O watchers other runtimes register through
 * `__ntsc_loop_watch`. When nothing keeps the process alive, 'beforeExit' and
 * 'exit' run and the process ends with process.exitCode.
 */
import { abi } from "native:ffi";
import { stringFromByte as __ntsc_process_byte } from "native:string";
import { __ntsc_errors_received } from "native:errors";
import { __ntsc_array_push_native, __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api, __ntsc_string_out_native } from "native:ts";
import {
  __ntsc_process_os_argv,
  __ntsc_process_os_chdir,
  __ntsc_process_os_cwd,
  __ntsc_process_os_environ,
  __ntsc_process_os_errno,
  __ntsc_process_os_exit,
  __ntsc_process_os_getgid,
  __ntsc_process_os_getuid,
  __ntsc_process_os_hrtime,
  __ntsc_process_os_kill,
  __ntsc_process_os_machine,
  __ntsc_process_os_monotonic_ms,
  __ntsc_process_os_name,
  __ntsc_process_os_pid,
  __ntsc_process_os_ppid,
  __ntsc_process_os_rss,
  __ntsc_process_os_signal_leave,
  __ntsc_process_os_signal_next,
  __ntsc_process_os_signal_take,
  __ntsc_process_os_signals,
  __ntsc_process_os_signals_open,
  __ntsc_process_os_usage,
  __ntsc_process_os_wait,
  __ntsc_process_os_watch,
  __ntsc_process_os_watch_child,
  __ntsc_process_os_write,
} from "./platform.ts";

type __NtscProcessListener = (...args: unknown[]) => void;
type __NtscLoopCallback = (readable: boolean, writable: boolean, failed: boolean) => void;

// Weak hooks: the feature's transform gives each one a body when the program has
// the runtime it reaches (promise continuations, timers); otherwise they stay empty.
function __ntsc_process_hook_microtasks(): void {}
function __ntsc_process_hook_rejections(): number {
  return 0;
}
function __ntsc_process_hook_timers_phase_begin(): void {}
function __ntsc_process_hook_timers_phase_next(): number {
  return 0;
}
function __ntsc_process_hook_timers_active(): number {
  return 0;
}
function __ntsc_process_hook_timers_pending(): number {
  return 0;
}
function __ntsc_process_hook_timers_wait(): void {}
function __ntsc_process_hook_timers_shutdown(): void {}
/** Runs once the process object exists, before the program: native:child_process sets up a forked child's IPC here. */
function __ntsc_process_hook_ready(): void {}
/** process.stdin, made on the first read (runtime/stdin.ts, woven when a source reads process.stdin). */
function __ntsc_process_hook_stdin(): unknown {
  return undefined;
}

const __NTSC_POLLIN = 1;
const __NTSC_POLLOUT = 4;
const __NTSC_POLLERR = 8;
const __NTSC_POLLHUP = 16;

// --- events ------------------------------------------------------------------

let __ntsc_process_event_names!: string[];
let __ntsc_process_event_listeners!: __NtscProcessListener[];
let __ntsc_process_event_once!: boolean[];
let __ntsc_process_events_ready = false;

function __ntsc_process_events_ensure(): void {
  if (__ntsc_process_events_ready) return;
  __ntsc_process_event_names = [];
  __ntsc_process_event_listeners = [];
  __ntsc_process_event_once = [];
  __ntsc_process_events_ready = true;
}

function __ntsc_process_add_listener(event: string, listener: __NtscProcessListener, once: boolean, prepend: boolean): void {
  __ntsc_process_events_ensure();
  if (event.startsWith("SIG") && __ntsc_process_listener_count(event) === 0) __ntsc_process_signal_begin(event);
  if (!prepend) {
    __ntsc_array_push_native(__ntsc_process_event_names, event);
    __ntsc_array_push_native(__ntsc_process_event_listeners, listener);
    __ntsc_array_push_native(__ntsc_process_event_once, once);
    __ntsc_process_ipc_refresh();
    return;
  }
  const names: string[] = [event];
  const listeners: __NtscProcessListener[] = [listener];
  const onces: boolean[] = [once];
  let index = 0;
  while (index < __ntsc_process_event_names.length) {
    __ntsc_array_push_native(names, __ntsc_process_event_names[index]!);
    __ntsc_array_push_native(listeners, __ntsc_process_event_listeners[index]!);
    __ntsc_array_push_native(onces, __ntsc_process_event_once[index]!);
    index += 1;
  }
  __ntsc_process_event_names = names;
  __ntsc_process_event_listeners = listeners;
  __ntsc_process_event_once = onces;
  __ntsc_process_ipc_refresh();
}

// A forked child's IPC channel (native:child_process) is ref'd while 'message'
// or 'disconnect' listeners exist, as Node's _forkChild does with newListener.
let __ntsc_process_ipc_listeners: ((count: number) => void) | null = null;

function __ntsc_process_ipc_refresh(): void {
  const hook = __ntsc_process_ipc_listeners;
  if (hook === null) return;
  hook(__ntsc_process_listener_count("message") + __ntsc_process_listener_count("disconnect"));
}

/** Removes the listeners for which `keep` is false, preserving order. */
function __ntsc_process_filter_listeners(event: string, listener: __NtscProcessListener | undefined, firstOnly: boolean): void {
  __ntsc_process_events_ensure();
  const names: string[] = [];
  const listeners: __NtscProcessListener[] = [];
  const onces: boolean[] = [];
  let removed = false;
  let index = 0;
  while (index < __ntsc_process_event_names.length) {
    const name = __ntsc_process_event_names[index]!;
    const current = __ntsc_process_event_listeners[index]!;
    const matches = name === event && (listener === undefined || current === listener) && !(firstOnly && removed);
    if (matches) {
      removed = true;
    } else {
      __ntsc_array_push_native(names, name);
      __ntsc_array_push_native(listeners, current);
      __ntsc_array_push_native(onces, __ntsc_process_event_once[index]!);
    }
    index += 1;
  }
  __ntsc_process_event_names = names;
  __ntsc_process_event_listeners = listeners;
  __ntsc_process_event_once = onces;
  if (removed && event.startsWith("SIG") && __ntsc_process_listener_count(event) === 0) __ntsc_process_signal_end(event);
  __ntsc_process_ipc_refresh();
}

// --- signals -----------------------------------------------------------------

/** The signals with a listener. While there is one, the loop waits on descriptors, never only on the timers. */
let __ntsc_process_signals_heard = 0;

/** The number of a signal, or 0: `SIGFOO` is the name of an event like any other. */
function __ntsc_process_signal_number(name: string): number {
  return __ntsc_process_os_signals.indexOf(name) + 1;
}

/** Node's error of a system call: `kill ESRCH`, with errno, code and syscall. */
function __ntsc_process_system_error(syscall: string, errno: number): Error {
  const code = errno === 1 ? "EPERM" : errno === 3 ? "ESRCH" : errno === 22 ? "EINVAL" : errno === 24 ? "EMFILE" : "EIO";
  const error = new Error(syscall + " " + code);
  __ntsc_process_set_field(error, "errno", -errno);
  __ntsc_process_set_field(error, "code", code);
  __ntsc_process_set_field(error, "syscall", syscall);
  return error;
}

/** The first listener of a signal: it comes to the loop instead of ending the program. As in Node, listening does not keep the process alive. */
function __ntsc_process_signal_begin(event: string): void {
  if (__ntsc_process_os_signals.length === 0) __ntsc_process_os_signals_open();
  const signal = __ntsc_process_signal_number(event);
  if (signal === 0) return;
  // The instruction that failed runs again when the listener returns: the program would never leave it.
  if (event === "SIGSEGV" || event === "SIGBUS" || event === "SIGILL" || event === "SIGFPE" || event === "SIGTRAP") {
    throw new Error("native:process: " + event + " é uma falha do próprio programa e não tem como ser escutado");
  }
  const end = __ntsc_process_os_signals_open();
  if (end < 0 || __ntsc_process_os_signal_take(signal) !== 0) throw __ntsc_process_system_error("uv_signal_start", __ntsc_process_os_errno());
  __ntsc_loop_watch(end, true, false, __ntsc_process_signals_arrived);
  __ntsc_loop_set_ref(end, false);
  __ntsc_process_signals_heard += 1;
}

/** Without a listener the signal does again what the system does with it. */
function __ntsc_process_signal_end(event: string): void {
  const signal = __ntsc_process_signal_number(event);
  if (signal === 0) return;
  __ntsc_process_os_signal_leave(signal);
  __ntsc_process_signals_heard -= 1;
}

function __ntsc_process_signals_arrived(): void {
  while (true) {
    const signal = __ntsc_process_os_signal_next();
    if (signal === 0) return;
    const name = __ntsc_process_os_signals[signal - 1]!;
    __ntsc_process_emit(name, [name, signal]);
    __ntsc_process_drain_jobs();
  }
}

function __ntsc_process_listener_count(event: string): number {
  if (!__ntsc_process_events_ready) return 0;
  let count = 0;
  let index = 0;
  while (index < __ntsc_process_event_names.length) {
    if (__ntsc_process_event_names[index] === event) count += 1;
    index += 1;
  }
  return count;
}

function __ntsc_process_emit(event: string, args: unknown[]): boolean {
  if (!__ntsc_process_events_ready) return false;
  // Listeners added while emitting run on the next emit, as in Node.
  const snapshot: __NtscProcessListener[] = [];
  const onces: boolean[] = [];
  let index = 0;
  while (index < __ntsc_process_event_names.length) {
    if (__ntsc_process_event_names[index] === event) {
      __ntsc_array_push_native(snapshot, __ntsc_process_event_listeners[index]!);
      __ntsc_array_push_native(onces, __ntsc_process_event_once[index]!);
    }
    index += 1;
  }
  index = 0;
  while (index < snapshot.length) {
    const listener = snapshot[index]!;
    if (onces[index]) __ntsc_process_filter_listeners(event, listener, true);
    listener(...args);
    index += 1;
  }
  return snapshot.length > 0;
}

// --- nextTick ------------------------------------------------------------------

let __ntsc_process_tick_callbacks!: __NtscProcessListener[];
let __ntsc_process_tick_args!: unknown[][];
let __ntsc_process_tick_head = 0;
let __ntsc_process_ticks_ready = false;

export function __ntsc_process_queue_tick(callback: __NtscProcessListener, args: unknown[]): void {
  if (!__ntsc_process_ticks_ready) {
    __ntsc_process_tick_callbacks = [];
    __ntsc_process_tick_args = [];
    __ntsc_process_tick_head = 0;
    __ntsc_process_ticks_ready = true;
  }
  __ntsc_array_push_native(__ntsc_process_tick_callbacks, callback);
  __ntsc_array_push_native(__ntsc_process_tick_args, args);
}

function __ntsc_process_drain_ticks(): void {
  if (!__ntsc_process_ticks_ready) return;
  while (__ntsc_process_tick_head < __ntsc_process_tick_callbacks.length) {
    const index = __ntsc_process_tick_head;
    __ntsc_process_tick_head = index + 1;
    const callback = __ntsc_process_tick_callbacks[index]!;
    try {
      callback(...__ntsc_process_tick_args[index]!);
    } catch (error) {
      __ntsc_process_fatal(error);
    }
  }
  __ntsc_process_ticks_ready = false;
}

/** nextTick jobs, then promise continuations, until both queues are empty; then the promises that failed and nobody handled. */
export function __ntsc_process_drain_jobs(): void {
  while (true) {
    __ntsc_process_drain_ticks();
    __ntsc_process_hook_microtasks();
    if (!__ntsc_process_ticks_ready && __ntsc_process_hook_rejections() === 0) return;
  }
}

// --- setImmediate ---------------------------------------------------------------

let __ntsc_process_immediate_callbacks!: __NtscProcessListener[];
let __ntsc_process_immediate_args!: unknown[][];
let __ntsc_process_immediate_ids!: number[];
let __ntsc_process_immediate_head = 0;
let __ntsc_process_immediates_ready = false;
let __ntsc_process_next_immediate = 1;
export let __ntsc_process_immediates_alive = 0;

/** Queues `callback(...args)` for the check phase of the loop; returns its id. */
export function __ntsc_process_set_immediate(callback: __NtscProcessListener, args: unknown[]): number {
  if (!__ntsc_process_immediates_ready) {
    __ntsc_process_immediate_callbacks = [];
    __ntsc_process_immediate_args = [];
    __ntsc_process_immediate_ids = [];
    __ntsc_process_immediate_head = 0;
    __ntsc_process_immediates_ready = true;
  }
  const id = __ntsc_process_next_immediate;
  __ntsc_process_next_immediate = id + 1;
  __ntsc_array_push_native(__ntsc_process_immediate_callbacks, callback);
  __ntsc_array_push_native(__ntsc_process_immediate_args, args);
  __ntsc_array_push_native(__ntsc_process_immediate_ids, id);
  __ntsc_process_immediates_alive += 1;
  return id;
}

export function __ntsc_process_clear_immediate(id: number): void {
  if (!__ntsc_process_immediates_ready) return;
  let index = __ntsc_process_immediate_head;
  while (index < __ntsc_process_immediate_ids.length) {
    if (__ntsc_process_immediate_ids[index] === id) {
      __ntsc_process_immediate_ids[index] = 0;
      __ntsc_process_immediates_alive -= 1;
      return;
    }
    index += 1;
  }
}

/** Runs the immediates queued before this call (the ones they queue wait for the next turn). */
export function __ntsc_process_run_immediates(): void {
  if (!__ntsc_process_immediates_ready) return;
  const end = __ntsc_process_immediate_callbacks.length;
  while (__ntsc_process_immediate_head < end) {
    const index = __ntsc_process_immediate_head;
    __ntsc_process_immediate_head = index + 1;
    if (__ntsc_process_immediate_ids[index] === 0) continue;
    __ntsc_process_immediate_ids[index] = 0;
    __ntsc_process_immediates_alive -= 1;
    const callback = __ntsc_process_immediate_callbacks[index]!;
    try {
      callback(...__ntsc_process_immediate_args[index]!);
    } catch (error) {
      __ntsc_process_fatal(error);
    }
    __ntsc_process_drain_jobs();
  }
  if (__ntsc_process_immediate_head >= __ntsc_process_immediate_callbacks.length) __ntsc_process_immediates_ready = false;
}

// --- close callbacks (libuv's closing phase) ----------------------------------------

let __ntsc_process_closing_callbacks!: __NtscProcessListener[];
let __ntsc_process_closing_args!: unknown[][];
let __ntsc_process_closing_ready = false;
export let __ntsc_process_closing_alive = 0;

/**
 * Queues `callback(...args)` for the close phase of this turn of the loop: after
 * the check phase, as libuv runs the close callbacks of the handles closed in
 * the turn (Node emits a socket's 'close' there).
 */
export function __ntsc_process_on_close(callback: __NtscProcessListener, args: unknown[]): void {
  if (!__ntsc_process_closing_ready) {
    __ntsc_process_closing_callbacks = [];
    __ntsc_process_closing_args = [];
    __ntsc_process_closing_ready = true;
  }
  __ntsc_array_push_native(__ntsc_process_closing_callbacks, callback);
  __ntsc_array_push_native(__ntsc_process_closing_args, args);
  __ntsc_process_closing_alive += 1;
}

/** Runs the close callbacks queued before this call (the ones they queue wait for the next turn). */
export function __ntsc_process_run_closing(): void {
  if (!__ntsc_process_closing_ready) return;
  const callbacks = __ntsc_process_closing_callbacks;
  const args = __ntsc_process_closing_args;
  __ntsc_process_closing_ready = false;
  __ntsc_process_closing_alive = 0;
  let index = 0;
  while (index < callbacks.length) {
    const callback = callbacks[index]!;
    try {
      callback(...args[index]!);
    } catch (error) {
      __ntsc_process_fatal(error);
    }
    __ntsc_process_drain_jobs();
    index += 1;
  }
}

// --- I/O watchers ----------------------------------------------------------------

export let __ntsc_loop_fds!: number[];
export let __ntsc_loop_events!: number[];
let __ntsc_loop_refs!: boolean[];
let __ntsc_loop_callbacks!: __NtscLoopCallback[];
let __ntsc_loop_ready = false;

function __ntsc_loop_ensure(): void {
  if (__ntsc_loop_ready) return;
  __ntsc_loop_fds = [];
  __ntsc_loop_events = [];
  __ntsc_loop_refs = [];
  __ntsc_loop_callbacks = [];
  __ntsc_loop_ready = true;
}

function __ntsc_loop_slot(fd: number): number {
  __ntsc_loop_ensure();
  let index = 0;
  while (index < __ntsc_loop_fds.length) {
    if (__ntsc_loop_fds[index] === fd) return index;
    index += 1;
  }
  return -1;
}

/** Calls `callback` from the loop while `fd` is readable and/or writable. */
export function __ntsc_loop_watch(fd: number, readable: boolean, writable: boolean, callback: __NtscLoopCallback): void {
  const events = (readable ? __NTSC_POLLIN : 0) + (writable ? __NTSC_POLLOUT : 0);
  const existing = __ntsc_loop_slot(fd);
  if (existing >= 0) {
    if (__ntsc_loop_events[existing] !== events) __ntsc_process_os_watch(fd, events, __ntsc_loop_events[existing]!);
    __ntsc_loop_events[existing] = events;
    __ntsc_loop_callbacks[existing] = callback;
    return;
  }
  __ntsc_process_os_watch(fd, events, -1);
  const free = __ntsc_loop_slot(-1);
  if (free >= 0) {
    __ntsc_loop_fds[free] = fd;
    __ntsc_loop_events[free] = events;
    __ntsc_loop_refs[free] = true;
    __ntsc_loop_callbacks[free] = callback;
    return;
  }
  __ntsc_array_push_native(__ntsc_loop_fds, fd);
  __ntsc_array_push_native(__ntsc_loop_events, events);
  __ntsc_array_push_native(__ntsc_loop_refs, true);
  __ntsc_array_push_native(__ntsc_loop_callbacks, callback);
}

export function __ntsc_loop_unwatch(fd: number): void {
  const slot = __ntsc_loop_slot(fd);
  if (slot < 0) return;
  __ntsc_process_os_watch(fd, 0, __ntsc_loop_events[slot]!);
  __ntsc_loop_fds[slot] = -1;
}

/** An unref'd watcher is still served, but does not keep the process alive. */
export function __ntsc_loop_set_ref(fd: number, ref: boolean): void {
  const slot = __ntsc_loop_slot(fd);
  if (slot >= 0) __ntsc_loop_refs[slot] = ref;
}

// Child processes (native:child_process): `onExit` reaps the child and says
// whether it had ended. The kernel queue reports the exit where it can; the
// children it does not watch are polled at every turn.
let __ntsc_loop_children!: number[];
let __ntsc_loop_child_refs!: boolean[];
let __ntsc_loop_child_kernel!: boolean[];
let __ntsc_loop_child_callbacks!: (() => boolean)[];
let __ntsc_loop_children_ready = false;
/**
 * Exits the kernel reported in the last wait, run after the next wait's I/O:
 * what the child wrote and closed before exiting (an IPC 'disconnect', stdio
 * EOF) is already in the kernel's buffers, and Node, whose children take
 * milliseconds to tear down, sees it before 'exit'.
 */
let __ntsc_loop_exits_pending!: number[];

function __ntsc_loop_children_ensure(): void {
  if (__ntsc_loop_children_ready) return;
  __ntsc_loop_children = [];
  __ntsc_loop_child_refs = [];
  __ntsc_loop_child_kernel = [];
  __ntsc_loop_child_callbacks = [];
  __ntsc_loop_exits_pending = [];
  __ntsc_loop_children_ready = true;
}

/** Calls `onExit` once child `pid` may have ended; it returns true when it reaped it. */
export function __ntsc_loop_watch_child(pid: number, onExit: () => boolean): void {
  __ntsc_loop_children_ensure();
  __ntsc_array_push_native(__ntsc_loop_children, pid);
  __ntsc_array_push_native(__ntsc_loop_child_refs, true);
  __ntsc_array_push_native(__ntsc_loop_child_kernel, __ntsc_process_os_watch_child(pid));
  __ntsc_array_push_native(__ntsc_loop_child_callbacks, onExit);
}

/** An unref'd child does not keep the process alive. */
export function __ntsc_loop_set_child_ref(pid: number, ref: boolean): void {
  if (!__ntsc_loop_children_ready) return;
  let index = 0;
  while (index < __ntsc_loop_children.length) {
    if (__ntsc_loop_children[index] === pid) __ntsc_loop_child_refs[index] = ref;
    index += 1;
  }
}

/** Runs the exit callback of child `pid` (all of them when `pid` < 0 and not kernel-watched); drops the reaped ones. */
function __ntsc_loop_check_children(pid: number): void {
  if (!__ntsc_loop_children_ready) return;
  let index = 0;
  while (index < __ntsc_loop_children.length) {
    const child = __ntsc_loop_children[index]!;
    const due = pid >= 0 ? child === pid : !__ntsc_loop_child_kernel[index]!;
    if (due) {
      const callback = __ntsc_loop_child_callbacks[index]!;
      let reaped = false;
      try {
        reaped = callback();
      } catch (error) {
        __ntsc_process_fatal(error);
        reaped = true;
      }
      __ntsc_process_drain_jobs();
      if (reaped) {
        __ntsc_loop_children.splice(index, 1);
        __ntsc_loop_child_refs.splice(index, 1);
        __ntsc_loop_child_kernel.splice(index, 1);
        __ntsc_loop_child_callbacks.splice(index, 1);
        continue;
      }
      // A kernel watch that fired without a reapable status is polled from now on.
      if (pid >= 0) __ntsc_loop_child_kernel[index] = false;
    }
    index += 1;
  }
}

function __ntsc_loop_polled_children(): number {
  if (!__ntsc_loop_children_ready) return 0;
  let count = 0;
  let index = 0;
  while (index < __ntsc_loop_children.length) {
    if (!__ntsc_loop_child_kernel[index]) count += 1;
    index += 1;
  }
  return count;
}

function __ntsc_loop_alive_watchers(): number {
  let count = 0;
  if (__ntsc_loop_children_ready) {
    let child = 0;
    while (child < __ntsc_loop_children.length) {
      if (__ntsc_loop_child_refs[child]) count += 1;
      child += 1;
    }
  }
  if (!__ntsc_loop_ready) return count;
  let index = 0;
  while (index < __ntsc_loop_fds.length) {
    if (__ntsc_loop_fds[index]! >= 0 && __ntsc_loop_refs[index]) count += 1;
    index += 1;
  }
  return count;
}

/**
 * One wait over the watched descriptors; each ready watcher's callback runs, then
 * the jobs. The callbacks go in the order the platform reports (on a kernel queue,
 * the order the descriptors became ready, as in libuv).
 */
export function __ntsc_loop_poll_once(timeoutMsArg: number): void {
  __ntsc_loop_ensure();
  const fds: number[] = [];
  const events: number[] = [];
  const children = __ntsc_loop_children_ready ? __ntsc_loop_children.length : 0;
  // A child the kernel does not watch is looked at every 10 ms; a deferred exit
  // only waits for the I/O already there.
  let timeoutMs = __ntsc_loop_polled_children() > 0 && (timeoutMsArg < 0 || timeoutMsArg > 10) ? 10 : timeoutMsArg;
  if (__ntsc_loop_children_ready && __ntsc_loop_exits_pending.length > 0) timeoutMs = 0;
  let index = 0;
  while (index < __ntsc_loop_fds.length) {
    const fd = __ntsc_loop_fds[index]!;
    if (fd >= 0) {
      __ntsc_array_push_native(fds, fd);
      __ntsc_array_push_native(events, __ntsc_loop_events[index]!);
    }
    index += 1;
  }
  if (fds.length === 0 && children === 0) return;
  const readyFds: number[] = [];
  const readyEvents: number[] = [];
  const ready = __ntsc_process_os_wait(fds, events, readyFds, readyEvents, timeoutMs);
  const exited: number[] = [];
  index = 0;
  while (index < ready) {
    const happened = readyEvents[index]!;
    if (readyFds[index]! < -1) {
      // A child's exit from the kernel queue (descriptor -(pid + 2)): after the next wait's I/O.
      __ntsc_array_push_native(exited, -readyFds[index]! - 2);
    } else if (happened !== 0) {
      // The watcher may have been removed or replaced by an earlier callback.
      const slot = __ntsc_loop_slot(readyFds[index]!);
      if (slot >= 0) {
        const failed = (happened & (__NTSC_POLLERR + __NTSC_POLLHUP)) !== 0;
        const callback = __ntsc_loop_callbacks[slot]!;
        try {
          callback((happened & __NTSC_POLLIN) !== 0 || failed, (happened & __NTSC_POLLOUT) !== 0, failed);
        } catch (error) {
          __ntsc_process_fatal(error);
        }
        __ntsc_process_drain_jobs();
      }
    }
    index += 1;
  }
  if (__ntsc_loop_children_ready) {
    const due = __ntsc_loop_exits_pending;
    __ntsc_loop_exits_pending = exited;
    let at = 0;
    while (at < due.length) {
      __ntsc_loop_check_children(due[at]!);
      at += 1;
    }
  }
  __ntsc_loop_check_children(-1);
}

function __ntsc_process_loop_until_idle(): void {
  __ntsc_process_drain_jobs();
  while (true) {
    // Timers phase: nextTick and promise jobs run after each callback.
    __ntsc_process_hook_timers_phase_begin();
    while (true) {
      let ran = 0;
      try {
        ran = __ntsc_process_hook_timers_phase_next();
      } catch (error) {
        __ntsc_process_fatal(error);
        ran = 1;
      }
      if (ran === 0) break;
      __ntsc_process_drain_jobs();
    }
    const watchers = __ntsc_loop_alive_watchers();
    const timers = __ntsc_process_hook_timers_active();
    const immediates = __ntsc_process_immediates_alive;
    const closing = __ntsc_process_closing_alive;
    const signals = __ntsc_process_signals_heard;
    if (watchers === 0 && immediates === 0 && closing === 0) {
      if (timers === 0) return;
      if (signals === 0) {
        __ntsc_process_hook_timers_wait();
        continue;
      }
    }
    // Poll phase: without waiting while immediates or close callbacks are
    // queued; timers (also the ones without a ref) are drained between polls,
    // so a short timeout keeps them on time.
    const pending = __ntsc_process_hook_timers_pending();
    if (watchers > 0 || signals > 0) __ntsc_loop_poll_once(immediates > 0 || closing > 0 ? 0 : pending > 0 ? 1 : -1);
    // Check phase, then the close callbacks.
    __ntsc_process_run_immediates();
    __ntsc_process_run_closing();
  }
}

// --- warnings (Node's lib/internal/process/warning.js) -----------------------------

let __ntsc_process_warning_hint_shown = false;

function __ntsc_process_set_field(target: unknown, key: string, value: unknown): void {
  (target as Record<string, unknown>)[key] = value;
}

function __ntsc_process_arg_type(name: string, expected: string, value: unknown): TypeError {
  const error = new TypeError("The \"" + name + "\" argument must be " + expected + ". Received " + __ntsc_errors_received(value));
  __ntsc_process_set_field(error, "code", "ERR_INVALID_ARG_TYPE");
  return error;
}

interface __NtscResourceUsage {
  userCPUTime: number;
  systemCPUTime: number;
  maxRSS: number;
  sharedMemorySize: number;
  unsharedDataSize: number;
  unsharedStackSize: number;
  minorPageFault: number;
  majorPageFault: number;
  swappedOut: number;
  fsRead: number;
  fsWrite: number;
  ipcSent: number;
  ipcReceived: number;
  signalsCount: number;
  voluntaryContextSwitches: number;
  involuntaryContextSwitches: number;
}

/** Node's check of the reading given to cpuUsage. */
function __ntsc_process_check_usage(field: string, value: number): void {
  if (value >= 0 && value <= Number.MAX_SAFE_INTEGER) return;
  const error = new RangeError("The property 'prevValue." + field + "' is invalid. Received " + value);
  __ntsc_process_set_field(error, "code", "ERR_INVALID_ARG_VALUE");
  throw error;
}

/** The program name of `path` without a trailing ".exe" (Node's path.basename(argv0, '.exe')). */
function __ntsc_process_program_name(path: string): string {
  let start = path.byteLength;
  while (start > 0 && path.byteAt(start - 1) !== 47) start -= 1;
  const name = path.byteSlice(start);
  return name.endsWith(".exe") ? name.byteSlice(0, name.byteLength - 4) : name;
}

/** Node's onWarning: "(node:PID) [CODE] Name: message", then the --trace-warnings hint once. */
function __ntsc_process_on_warning(warning: unknown): void {
  if (!(warning instanceof Error)) return;
  const name = __ntsc_json_plain_get_property_api<unknown>(warning, "name");
  const code = __ntsc_json_plain_get_property_api<unknown>(warning, "code");
  const isDeprecation = name === "DeprecationWarning";
  if (isDeprecation && __ntsc_process.noDeprecation === true) return;
  let message = "(node:" + __ntsc_process.pid + ") ";
  if (typeof code === "string" && code.byteLength > 0) message += "[" + code + "] ";
  const label = typeof name === "string" ? name : "Error";
  message += warning.message.byteLength > 0 ? label + ": " + warning.message : label;
  const detail = __ntsc_json_plain_get_property_api<unknown>(warning, "detail");
  if (typeof detail === "string") message += "\n" + detail;
  if (!__ntsc_process_warning_hint_shown) {
    const flag = isDeprecation ? "--trace-deprecation" : "--trace-warnings";
    message += "\n(Use `" + __ntsc_process_program_name(__ntsc_process.argv0) + " " + flag + " ...` to show where the warning was created)";
    __ntsc_process_warning_hint_shown = true;
  }
  __ntsc_process_os_write(2, message + "\n");
}

// --- process -------------------------------------------------------------------

/**
 * process.stdout / process.stderr: a write stream as far as `readable.pipe()`
 * and the tests use one (write of a string or bytes, end, the listener
 * methods). A pipe never ends them (Node's pipe skips process.stdout/stderr);
 * `__ntsc_process_stdio` marks them for native:stream.
 */
class __NtscProcessStream {
  fd: number;
  writable: boolean;
  __ntsc_process_stdio: boolean;
  __ntsc_events: string[];
  __ntsc_handlers: ((...args: unknown[]) => void)[];
  __ntsc_once: boolean[];
  constructor(fd: number) {
    this.fd = fd;
    this.writable = true;
    this.__ntsc_process_stdio = true;
    this.__ntsc_events = [];
    this.__ntsc_handlers = [];
    this.__ntsc_once = [];
  }

  write(chunk: unknown, encodingOrCallback?: unknown, callback?: unknown): boolean {
    let text = "";
    if (typeof chunk === "string") text = __ntsc_string_out_native(chunk);
    else if (chunk instanceof Uint8Array) {
      let index = 0;
      while (index < chunk.length) {
        text += __ntsc_process_byte(chunk[index]!);
        index += 1;
      }
    } else text = "" + chunk;
    const ok = __ntsc_process_os_write(this.fd, text);
    const done = typeof encodingOrCallback === "function" ? encodingOrCallback : callback;
    if (typeof done === "function") __ntsc_process_queue_tick(done as __NtscProcessListener, []);
    return ok;
  }

  /** Writes a last chunk; stdout/stderr stay open (Node cannot close them). */
  end(chunk?: unknown, encodingOrCallback?: unknown, callback?: unknown): this {
    const done = typeof chunk === "function" ? chunk : typeof encodingOrCallback === "function" ? encodingOrCallback : callback;
    if (chunk !== undefined && chunk !== null && typeof chunk !== "function") this.write(chunk);
    if (typeof done === "function") __ntsc_process_queue_tick(done as __NtscProcessListener, []);
    return this;
  }

  __ntsc_add(event: string, listener: (...args: unknown[]) => void, once: boolean, prepend: boolean): this {
    if (prepend) {
      this.__ntsc_events.unshift(event);
      this.__ntsc_handlers.unshift(listener);
      this.__ntsc_once.unshift(once);
    } else {
      __ntsc_array_push_native(this.__ntsc_events, event);
      __ntsc_array_push_native(this.__ntsc_handlers, listener);
      __ntsc_array_push_native(this.__ntsc_once, once);
    }
    return this;
  }
  on(event: string, listener: (...args: unknown[]) => void): this { return this.__ntsc_add(event, listener, false, false); }
  addListener(event: string, listener: (...args: unknown[]) => void): this { return this.__ntsc_add(event, listener, false, false); }
  once(event: string, listener: (...args: unknown[]) => void): this { return this.__ntsc_add(event, listener, true, false); }
  prependListener(event: string, listener: (...args: unknown[]) => void): this { return this.__ntsc_add(event, listener, false, true); }
  removeListener(event: string, listener: (...args: unknown[]) => void): this {
    let index = this.__ntsc_events.length - 1;
    while (index >= 0) {
      if (this.__ntsc_events[index] === event && this.__ntsc_handlers[index] === listener) {
        this.__ntsc_events.splice(index, 1);
        this.__ntsc_handlers.splice(index, 1);
        this.__ntsc_once.splice(index, 1);
        break;
      }
      index -= 1;
    }
    return this;
  }
  off(event: string, listener: (...args: unknown[]) => void): this { return this.removeListener(event, listener); }
  listenerCount(event: string): number {
    let count = 0;
    let index = 0;
    while (index < this.__ntsc_events.length) {
      if (this.__ntsc_events[index] === event) count += 1;
      index += 1;
    }
    return count;
  }
  emit(event: string, ...args: unknown[]): boolean {
    const handlers: ((...args: unknown[]) => void)[] = [];
    let index = 0;
    while (index < this.__ntsc_events.length) {
      if (this.__ntsc_events[index] === event) {
        __ntsc_array_push_native(handlers, this.__ntsc_handlers[index]!);
        if (this.__ntsc_once[index] === true) {
          this.__ntsc_events.splice(index, 1);
          this.__ntsc_handlers.splice(index, 1);
          this.__ntsc_once.splice(index, 1);
          continue;
        }
      }
      index += 1;
    }
    index = 0;
    while (index < handlers.length) {
      handlers[index]!(...args);
      index += 1;
    }
    return handlers.length > 0;
  }
}

function __ntsc_process_node_arch(machine: string): string {
  if (machine === "arm64" || machine === "aarch64") return "arm64";
  if (machine === "x86_64" || machine === "amd64") return "x64";
  if (machine.startsWith("arm")) return "arm";
  return machine;
}

function __ntsc_process_build_env(): Record<string, string> {
  const env: Record<string, string> = {};
  const entries = __ntsc_process_os_environ();
  let index = 0;
  while (index < entries.length) {
    const entry = entries[index]!;
    const separator = entry.byteIndexOf("=");
    if (separator > 0) env[entry.byteSlice(0, separator)] = entry.byteSlice(separator + 1);
    index += 1;
  }
  return env;
}

function __ntsc_process_build_argv(): string[] {
  // Node's layout: [execPath, script, ...arguments]. A native program is its own
  // script, so argv[1] repeats the executable and the arguments start at argv[2].
  const raw = __ntsc_process_os_argv();
  const argv: string[] = [];
  const executable = raw.length > 0 ? raw[0]! : "";
  __ntsc_array_push_native(argv, executable);
  __ntsc_array_push_native(argv, executable);
  // Run the way Node runs a script, with its own path as the first argument
  // (`spawn(process.execPath, [process.argv[1], ...])`, fork), that argument is
  // the script, not an argument.
  let index = raw.length > 1 && raw[1] === executable ? 2 : 1;
  while (index < raw.length) {
    __ntsc_array_push_native(argv, raw[index]!);
    index += 1;
  }
  return argv;
}

let __ntsc_process_exiting = false;

class __NtscProcess {
  platform: string;
  arch: string;
  argv: string[];
  execArgv: string[];
  execPath: string;
  /** Set in a forked child (native:child_process): the IPC channel's send/disconnect. */
  send: ((...args: unknown[]) => boolean) | undefined;
  disconnect: (() => void) | undefined;
  connected: boolean | undefined;
  channel: unknown;
  pid: number;
  env: Record<string, string>;
  exitCode: number | undefined;
  stdout: __NtscProcessStream;
  stderr: __NtscProcessStream;
  __ntsc_stdin: unknown;
  startedAt: number;
  /** Node's argv0: the program as invoked (argv[0] before it is made absolute). */
  argv0: string;
  release: { name: string };
  /**
   * The Node API ts-native follows (v22.22.2) and the OpenSSL its TLS mirrors
   * in errors and codes (the reference Node's); no OpenSSL is linked
   * (KNOWN_ISSUES §189).
   */
  version: string;
  versions: { node: string; openssl: string };
  /** Node 22's process.features, true to what ts-native has (no inspector, no OCSP stapling, no require). */
  features: {
    inspector: boolean; debug: boolean; uv: boolean; ipv6: boolean; tls_alpn: boolean; tls_sni: boolean; tls_ocsp: boolean;
    tls: boolean; openssl_is_boringssl: boolean; cached_builtins: boolean; require_module: boolean; typescript: string;
  };
  config: {
    target_defaults: { cflags: string[]; default_configuration: string; defines: string[]; include_dirs: string[]; libraries: string[] };
    variables: { host_arch: string; target_arch: string; node_shared: boolean; node_shared_openssl: boolean; node_use_openssl: boolean; openssl_is_fips: boolean };
  };
  noDeprecation: boolean | undefined;
  throwDeprecation: boolean | undefined;
  traceDeprecation: boolean | undefined;
  traceProcessWarnings: boolean | undefined;

  constructor() {
    this.platform = __ntsc_process_os_name;
    this.arch = __ntsc_process_node_arch(__ntsc_process_os_machine());
    this.argv = __ntsc_process_build_argv();
    this.execArgv = [];
    this.execPath = this.argv[0]!;
    this.send = undefined;
    this.disconnect = undefined;
    this.connected = undefined;
    this.channel = undefined;
    this.pid = __ntsc_process_os_pid();
    this.env = __ntsc_process_build_env();
    this.exitCode = undefined;
    this.stdout = new __NtscProcessStream(1);
    this.stderr = new __NtscProcessStream(2);
    this.__ntsc_stdin = undefined;
    this.startedAt = __ntsc_process_os_monotonic_ms();
    this.argv0 = this.argv[0]!;
    this.release = { name: "node" };
    this.version = "v22.22.2";
    this.versions = { node: "22.22.2", openssl: "3.5.5" };
    this.features = {
      inspector: false, debug: false, uv: true, ipv6: true, tls_alpn: true, tls_sni: true, tls_ocsp: false,
      tls: true, openssl_is_boringssl: false, cached_builtins: true, require_module: false, typescript: "strip",
    };
    this.config = {
      target_defaults: { cflags: [], default_configuration: "Release", defines: [], include_dirs: [], libraries: [] },
      variables: {
        host_arch: this.arch,
        target_arch: this.arch,
        node_shared: false,
        node_shared_openssl: false,
        node_use_openssl: true,
        openssl_is_fips: false,
      },
    };
    this.noDeprecation = undefined;
    this.throwDeprecation = undefined;
    this.traceDeprecation = undefined;
    this.traceProcessWarnings = undefined;
    // Node's bootstrap: the default 'warning' listener writes to stderr (not with NODE_NO_WARNINGS=1).
    // (this.env: the module's process object is not assigned while it is being built.)
    if (this.env["NODE_NO_WARNINGS"] !== "1") __ntsc_process_add_listener("warning", __ntsc_process_on_warning, false, false);
  }

  /**
   * Node's process.emitWarning(warning, type? | options?, code?, ctor?): an Error
   * named after the type ('Warning'), with code and detail, emitted as
   * 'warning' on the next tick (lib/internal/process/warning.js).
   */
  /** Node's lazy getStdin: made on the first read, the same stream afterwards. */
  get stdin(): unknown {
    if (this.__ntsc_stdin === undefined) this.__ntsc_stdin = __ntsc_process_hook_stdin();
    return this.__ntsc_stdin;
  }

  emitWarning(warning: unknown, type?: unknown, code?: unknown, _ctor?: unknown): void {
    if (this.noDeprecation === true && type === "DeprecationWarning") return;
    let kind: unknown = type;
    let warningCode: unknown = code;
    let detail: unknown = undefined;
    if (kind !== null && typeof kind === "object" && !Array.isArray(kind)) {
      warningCode = __ntsc_json_plain_get_property_api<unknown>(kind, "code");
      const given = __ntsc_json_plain_get_property_api<unknown>(kind, "detail");
      if (typeof given === "string") detail = given;
      const named = __ntsc_json_plain_get_property_api<unknown>(kind, "type");
      kind = typeof named === "string" && named.byteLength > 0 ? named : "Warning";
    } else if (typeof kind === "function") {
      warningCode = undefined;
      kind = "Warning";
    }
    if (kind !== undefined && typeof kind !== "string") throw __ntsc_process_arg_type("type", "of type string", kind);
    if (typeof warningCode === "function") warningCode = undefined;
    else if (warningCode !== undefined && typeof warningCode !== "string") throw __ntsc_process_arg_type("code", "of type string", warningCode);
    let error: unknown = warning;
    if (typeof warning === "string") {
      const made = new Error(warning);
      __ntsc_process_set_field(made, "name", kind === undefined ? "Warning" : kind);
      if (warningCode !== undefined) __ntsc_process_set_field(made, "code", warningCode);
      if (detail !== undefined) __ntsc_process_set_field(made, "detail", detail);
      error = made;
    } else if (!(warning instanceof Error)) {
      throw __ntsc_process_arg_type("warning", "of type string or an instance of Error", warning);
    }
    if (__ntsc_json_plain_get_property_api<unknown>(error, "name") === "DeprecationWarning") {
      if (this.noDeprecation === true) return;
      if (this.throwDeprecation === true) {
        __ntsc_process_queue_tick((): void => { throw error; }, []);
        return;
      }
    }
    __ntsc_process_queue_tick((): void => { __ntsc_process_emit("warning", [error]); }, []);
  }

  on(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_add_listener(event, listener, false, false);
    return this;
  }

  addListener(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_add_listener(event, listener, false, false);
    return this;
  }

  prependListener(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_add_listener(event, listener, false, true);
    return this;
  }

  once(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_add_listener(event, listener, true, false);
    return this;
  }

  off(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_filter_listeners(event, listener, true);
    return this;
  }

  removeListener(event: string, listener: __NtscProcessListener): __NtscProcess {
    __ntsc_process_filter_listeners(event, listener, true);
    return this;
  }

  removeAllListeners(event?: string): __NtscProcess {
    if (event === undefined) {
      if (__ntsc_process_events_ready) for (const name of __ntsc_process_event_names) if (name.startsWith("SIG")) __ntsc_process_filter_listeners(name, undefined, false);
      __ntsc_process_events_ready = false;
      return this;
    }
    __ntsc_process_filter_listeners(event, undefined, false);
    return this;
  }

  emit(event: string, ...args: unknown[]): boolean {
    return __ntsc_process_emit(event, args);
  }

  listenerCount(event: string): number {
    return __ntsc_process_listener_count(event);
  }

  nextTick(callback: __NtscProcessListener, ...args: unknown[]): void {
    __ntsc_process_queue_tick(callback, args);
  }

  cwd(): string {
    return __ntsc_process_os_cwd();
  }

  /** Node's chdir: `CODE: text, chdir 'cwd' -> 'directory'` when it fails. */
  chdir(directoryArg: unknown): void {
    if (typeof directoryArg !== "string") {
      const directory = directoryArg;
      const error = new TypeError("The \"directory\" argument must be of type string. Received " + (directory === null ? "null" : directory === undefined ? "undefined" : typeof directory === "number" || typeof directory === "boolean" ? "type " + typeof directory + " (" + directory + ")" : "type " + typeof directory));
      (error as unknown as Record<string, unknown>)["code"] = "ERR_INVALID_ARG_TYPE";
      throw error;
    }
    const directory: string = directoryArg;
    const cwd = __ntsc_process_os_cwd();
    if (__ntsc_process_os_chdir(directory) === 0) return;
    const errno = __ntsc_process_os_errno();
    const code = errno === 2 ? "ENOENT" : errno === 13 ? "EACCES" : errno === 20 ? "ENOTDIR" : "EIO";
    const text = errno === 2 ? "no such file or directory" : errno === 13 ? "permission denied" : errno === 20 ? "not a directory" : "i/o error";
    const error = new Error(code + ": " + text + ", chdir '" + cwd + "' -> '" + directory + "'");
    const target = error as unknown as Record<string, unknown>;
    target["errno"] = -errno;
    target["code"] = code;
    target["syscall"] = "chdir";
    target["path"] = cwd;
    target["dest"] = directory;
    throw error;
  }

  uptime(): number {
    return (__ntsc_process_os_monotonic_ms() - this.startedAt) / 1000;
  }

  /** The real user id (getuid(2)). */
  getuid(): number {
    return __ntsc_process_os_getuid();
  }

  /** The real group id (getgid(2)). */
  getgid(): number {
    return __ntsc_process_os_getgid();
  }

  /**
   * Node's hrtime: [seconds, nanoseconds] of a monotonic clock with an arbitrary
   * origin; given an earlier reading, the difference since it (nanoseconds
   * borrowed from the seconds). Node's `hrtime.bigint()` needs bigint, which
   * ts-native does not have.
   */
  hrtime(time?: number[]): number[] {
    const now = __ntsc_process_os_hrtime();
    if (time === undefined) return now;
    let seconds = now[0]! - time[0]!;
    let nanoseconds = now[1]! - time[1]!;
    if (nanoseconds < 0) {
      seconds -= 1;
      nanoseconds += 1000000000;
    }
    const result: number[] = [];
    __ntsc_array_push_native(result, seconds);
    __ntsc_array_push_native(result, nanoseconds);
    return result;
  }

  /**
   * The memory the process holds: only `rss` (resident set size, bytes, read from the
   * kernel). heapTotal/heapUsed/external/arrayBuffers are not here: the allocator keeps
   * no live counters (its byte count is a snapshot from the last collection).
   */
  memoryUsage(): { rss: number } {
    const rss = __ntsc_process_os_rss();
    if (rss < 0) throw new Error("native:process: memoryUsage: o kernel não informou o tamanho residente");
    return { rss };
  }

  /** The process that started this one; asked at each read, since it changes when that one ends. */
  get ppid(): number {
    return __ntsc_process_os_ppid();
  }

  /** The time of processor the process used, in microseconds, or what it used since `previous`. */
  cpuUsage(previous?: { user: number; system: number }): { user: number; system: number } {
    const usage = __ntsc_process_os_usage();
    if (previous === undefined) return { user: usage[0]!, system: usage[1]! };
    __ntsc_process_check_usage("user", previous.user);
    __ntsc_process_check_usage("system", previous.system);
    return { user: usage[0]! - previous.user, system: usage[1]! - previous.system };
  }

  /** getrusage(2) with Node's names. */
  resourceUsage(): __NtscResourceUsage {
    const usage = __ntsc_process_os_usage();
    return {
      userCPUTime: usage[0]!,
      systemCPUTime: usage[1]!,
      maxRSS: usage[2]!,
      sharedMemorySize: usage[3]!,
      unsharedDataSize: usage[4]!,
      unsharedStackSize: usage[5]!,
      minorPageFault: usage[6]!,
      majorPageFault: usage[7]!,
      swappedOut: usage[8]!,
      fsRead: usage[9]!,
      fsWrite: usage[10]!,
      ipcSent: usage[11]!,
      ipcReceived: usage[12]!,
      signalsCount: usage[13]!,
      voluntaryContextSwitches: usage[14]!,
      involuntaryContextSwitches: usage[15]!,
    };
  }

  /** Node's kill: sends a signal (`SIGTERM` when it is not said; 0 only asks whether the process exists). Throws when the system refuses. */
  kill(pid: number, signal: string | number = "SIGTERM"): boolean {
    if (__ntsc_process_os_signals.length === 0) __ntsc_process_os_kill(pid, 0);
    if (!Number.isInteger(pid)) throw __ntsc_process_arg_type("pid", "of type number", pid);
    const number = typeof signal === "number" ? signal : __ntsc_process_signal_number(signal);
    if (!Number.isInteger(number) || (number === 0 && typeof signal === "string")) {
      const error = new TypeError("Unknown signal: " + signal);
      __ntsc_process_set_field(error, "code", "ERR_UNKNOWN_SIGNAL");
      throw error;
    }
    if (__ntsc_process_os_kill(pid, number) !== 0) throw __ntsc_process_system_error("kill", __ntsc_process_os_errno());
    return true;
  }

  /** Node's process.reallyExit (the raw binding): ends the process at once, without 'exit'. */
  reallyExit(code?: number): void {
    __ntsc_process_os_exit(code === undefined ? 0 : code);
  }

  exit(code?: number): void {
    if (code !== undefined) this.exitCode = code;
    __ntsc_process_exit_now(this.exitCode === undefined ? 0 : this.exitCode);
  }
}

const __ntsc_process = new __NtscProcess();

/** process.emitWarning for the other runtimes (tls: NODE_TLS_REJECT_UNAUTHORIZED, DEP0123). */
export function __ntsc_process_emit_warning(warning: unknown, type?: unknown, code?: unknown): void {
  __ntsc_process.emitWarning(warning, type, code);
}
__ntsc_process_hook_ready();

/** 'exit' listeners get the code; one of them may still set process.exitCode. */
function __ntsc_process_exit_now(code: number): void {
  if (!__ntsc_process_exiting) {
    __ntsc_process_exiting = true;
    __ntsc_process_emit("exit", [code]);
  }
  const finalCode = __ntsc_process.exitCode;
  __ntsc_process_os_exit(finalCode === undefined ? code : finalCode);
}

// --- uncaught exceptions ---------------------------------------------------------

/** What Node prints for an uncaught exception: `Name: message`, then the error's code. */
function __ntsc_process_describe(error: unknown): string {
  if (error instanceof Error) {
    let text = error.name + ": " + error.message;
    // By name: the error object has its own layout (KNOWN_ISSUES §61).
    const code = __ntsc_json_plain_get_property_api<unknown>(error, "code");
    if (typeof code === "string") text = text + " {\n  code: '" + code + "'\n}";
    return text;
  }
  if (typeof error === "string") return "Uncaught '" + error + "'";
  return "Uncaught " + error;
}

/** While the 'uncaughtException' listeners run. */
let __ntsc_process_in_fatal = false;

/**
 * Node's fatal exception: an exception no try caught reaches 'uncaughtException'
 * listeners; without one, it goes to stderr and the process exits with 1 after
 * the 'exit' listeners. One that a listener throws ends it at once, with 7.
 */
function __ntsc_process_fatal(error: unknown, origin: string = "uncaughtException", place: string = ""): void {
  if (!__ntsc_process_in_fatal && __ntsc_process_listener_count("uncaughtException") > 0) {
    __ntsc_process_in_fatal = true;
    __ntsc_process_emit("uncaughtException", [error, origin]);
    __ntsc_process_in_fatal = false;
    return;
  }
  let text = __ntsc_process_describe(error) + "\n";
  if (place !== "") text += "    in a promise that nothing handled, at " + place + "\n";
  __ntsc_process_os_write(2, text);
  if (__ntsc_process_in_fatal) __ntsc_process_os_exit(7);
  __ntsc_process.exitCode = 1;
  __ntsc_process_exit_now(1);
}

/**
 * A promise that failed and nobody handled: what the async runtime calls (features/process/index.ts). It comes back if a listener took it, one of
 * 'unhandledRejection' or else one of 'uncaughtException', as in Node.
 */
export function __ntsc_process_unhandled_rejection(error: unknown, place: string, promise: unknown): void {
  try {
    if (__ntsc_process_emit("unhandledRejection", [error, promise])) return;
  } catch (thrown) {
    __ntsc_process_fatal(thrown);
    return;
  }
  __ntsc_process_fatal(error, "unhandledRejection", place);
}

/**
 * The runtime core's trap for a throw outside every try (top-level code)
 * calls this when native:process is woven: a listener
 * handles it and the event loop runs, the rest of the top-level code is skipped,
 * as in Node. A program is an ES module, so Node reports both with the origin
 * 'unhandledRejection' (the module's evaluation is a promise). Never returns.
 */
@abi("value")
function ntsc_process_uncaught_runtime(error: unknown): number {
  __ntsc_process_fatal(error, "unhandledRejection");
  __ntsc_process_run_loop();
  __ntsc_process_finish();
  return 0;
}

/**
 * Runs the event loop until nothing keeps the process alive; 'beforeExit' may
 * schedule more work, which runs before 'exit'. Called after the top-level code.
 */
export function __ntsc_process_run_loop(): void {
  // A program is an ES module: its top-level code ends inside a promise job, so
  // the promise continuations it queued run before the nextTick jobs.
  __ntsc_process_hook_microtasks();
  while (true) {
    __ntsc_process_loop_until_idle();
    if (__ntsc_process_listener_count("beforeExit") === 0) break;
    const code = __ntsc_process.exitCode;
    __ntsc_process_emit("beforeExit", [code === undefined ? 0 : code]);
    __ntsc_process_drain_jobs();
    if (__ntsc_loop_alive_watchers() === 0 && __ntsc_process_hook_timers_active() === 0 && __ntsc_process_immediates_alive === 0 && __ntsc_process_closing_alive === 0) break;
  }
  __ntsc_process_hook_timers_shutdown();
}

/** Writes to the standard error stream (runtimes report through it). */
export function __ntsc_process_write_stderr(text: string): void {
  __ntsc_process_os_write(2, text);
}

/** For the other runtimes (native:util): `process.env[name]`, read at the call. */
export function __ntsc_process_env_value(name: string): string | undefined {
  return __ntsc_process.env[name];
}

/** For native:child_process in a forked child: installs process.send/disconnect/channel and the listener hook. */
export function __ntsc_process_install_ipc(send: (...args: unknown[]) => boolean, disconnect: () => void, channel: unknown, onListeners: (count: number) => void): void {
  __ntsc_process.send = send;
  __ntsc_process.disconnect = disconnect;
  __ntsc_process.channel = channel;
  __ntsc_process.connected = true;
  __ntsc_process_ipc_listeners = onListeners;
  __ntsc_process_ipc_refresh();
}

/** For native:child_process: process.connected, and process.channel = null once disconnected. */
export function __ntsc_process_set_connected(connected: boolean): void {
  __ntsc_process.connected = connected;
  if (!connected) __ntsc_process.channel = null;
}

/** For the other runtimes (native:child_process): process.emit(event, ...args). */
export function __ntsc_process_emit_event(event: string, args: unknown[]): boolean {
  return __ntsc_process_emit(event, args);
}

/** For the other runtimes (native:child_process): process.execPath. */
export function __ntsc_process_exec_path(): string {
  return __ntsc_process.execPath;
}

/** For native:child_process: a forked child drops NODE_CHANNEL_FD from its environment, as Node does. */
export function __ntsc_process_env_clear(name: string): void {
  (__ntsc_process.env as Record<string, string | undefined>)[name] = undefined;
}

/** For the other runtimes (native:child_process): process.env as "NAME=value" pairs, read at the call. */
export function __ntsc_process_env_pairs(): string[] {
  const env = __ntsc_process.env;
  const keys = __ntsc_json_object_keys_api(env);
  const out: string[] = [];
  let index = 0;
  while (index < keys.length) {
    const value = __ntsc_json_plain_get_property_api<unknown>(env, keys[index]!);
    if (value !== undefined) __ntsc_array_push_native(out, keys[index]! + "=" + value);
    index += 1;
  }
  return out;
}

/** For the other runtimes (native:path): `process.cwd()`. */
export function __ntsc_process_cwd(): string {
  return __ntsc_process_os_cwd();
}

/** For the other runtimes (native:util): the arguments of the program, without its own name. */
export function __ntsc_process_arguments(): string[] {
  return __ntsc_process.argv.slice(2);
}

/** For the other runtimes (native:util): `process.pid`. */
export function __ntsc_process_pid(): number {
  return __ntsc_process.pid;
}

/** End of the program: 'exit' listeners run, then the process ends with exitCode. */
export function __ntsc_process_finish(): void {
  const code = __ntsc_process.exitCode;
  __ntsc_process_exit_now(code === undefined ? 0 : code);
}

export { __ntsc_process as process };
export default __ntsc_process;
