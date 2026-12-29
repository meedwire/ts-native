import {
  __ntsc_array_push_native,
  __ntsc_timer_active_count_native,
  __ntsc_timer_arm_native,
  __ntsc_timer_cancel_native,
  __ntsc_timer_clock_native,
  __ntsc_timer_pop_ready_native,
  __ntsc_timer_refresh_native,
  __ntsc_timer_reserve_native,
  __ntsc_timer_shutdown_native,
  __ntsc_timer_wait_ready_or_empty_native,
} from "native:ts";

// Callback registry — initialized LAZILY on first use, never at module init.
// Module top-level statements run inside the generated `main`, which on shared
// Android builds executes from `.init_array` at System.loadLibrary time; the
// GC allocator is not serviceable that early there (ntsc_alloc_heap returns 0
// → SIGSEGV). Keeping module init allocation-free sidesteps that entirely and
// costs one branch per registry access.
//
// A timer is here by its id from the moment it is made until it is cancelled or, when it runs once, runs: open addressing over three arrays,
// where id 0 is a free place. Ids are one after the other, and so would be their places: a thousand timers would be one run, which each cancel walks.
// `__NTSC_TIMERS_SPREAD` is odd, so that those of a table never share a place, and puts them apart.
let __ntsc_timer_ids!: number[];
let __ntsc_timer_callbacks!: Array<(() => void) | undefined>;
let __ntsc_timer_flags!: number[];
let __ntsc_timers_mask = -1;
let __ntsc_timers_held = 0;
let __ntsc_timers_last_id = 0;
let __ntsc_timers_unref_count = 0;
const __NTSC_TIMERS_SPREAD = 40503;
const __NTSC_TIMER_REPEATS = 1;
// `timeout.unref()`: it still fires, but does not keep the native:process loop alive.
const __NTSC_TIMER_UNREF = 2;

// Where ID is, or the free place where it goes.
function __ntsc_timers_place(id: number): number {
  let at = (id * __NTSC_TIMERS_SPREAD) & __ntsc_timers_mask;
  while (__ntsc_timer_ids[at] !== 0 && __ntsc_timer_ids[at] !== id) at = (at + 1) & __ntsc_timers_mask;
  return at;
}

function __ntsc_timers_find_index(id: number): number {
  if (__ntsc_timers_held === 0 || id <= 0) return -1;
  const at = __ntsc_timers_place(id);
  return __ntsc_timer_ids[at] === id ? at : -1;
}

function __ntsc_timers_resize(places: number): void {
  const ids = __ntsc_timer_ids;
  const callbacks = __ntsc_timer_callbacks;
  const flags = __ntsc_timer_flags;
  const before = __ntsc_timers_mask + 1;
  __ntsc_timer_ids = [];
  __ntsc_timer_callbacks = [];
  __ntsc_timer_flags = [];
  for (let at = 0; at < places; at += 1) {
    __ntsc_array_push_native(__ntsc_timer_ids, 0);
    __ntsc_array_push_native(__ntsc_timer_callbacks, undefined);
    __ntsc_array_push_native(__ntsc_timer_flags, 0);
  }
  __ntsc_timers_mask = places - 1;
  for (let from = 0; from < before; from += 1) {
    const id = ids[from]!;
    if (id === 0) continue;
    const at = __ntsc_timers_place(id);
    __ntsc_timer_ids[at] = id;
    __ntsc_timer_callbacks[at] = callbacks[from];
    __ntsc_timer_flags[at] = flags[from]!;
  }
}

function __ntsc_timers_store_callback(
  id: number,
  callback: () => void,
  repeat: boolean,
): void {
  if (__ntsc_timers_held * 4 >= (__ntsc_timers_mask + 1) * 3) __ntsc_timers_resize(__ntsc_timers_mask < 0 ? 16 : (__ntsc_timers_mask + 1) * 2);
  const at = __ntsc_timers_place(id);
  __ntsc_timer_ids[at] = id;
  __ntsc_timer_callbacks[at] = callback;
  __ntsc_timer_flags[at] = repeat ? __NTSC_TIMER_REPEATS : 0;
  __ntsc_timers_held += 1;
  __ntsc_timers_last_id = id;
}

function __ntsc_timers_delete_callback(id: number): void {
  let hole = __ntsc_timers_find_index(id);
  if (hole < 0) return;
  if ((__ntsc_timer_flags[hole]! & __NTSC_TIMER_UNREF) !== 0) __ntsc_timers_unref_count -= 1;
  __ntsc_timers_held -= 1;
  // The ones after it that are not where their id says come back, so that a search never stops early.
  const mask = __ntsc_timers_mask;
  let at = (hole + 1) & mask;
  while (__ntsc_timer_ids[at] !== 0) {
    const other = __ntsc_timer_ids[at]!;
    if (((at - ((other * __NTSC_TIMERS_SPREAD) & mask)) & mask) >= ((at - hole) & mask)) {
      __ntsc_timer_ids[hole] = other;
      __ntsc_timer_callbacks[hole] = __ntsc_timer_callbacks[at];
      __ntsc_timer_flags[hole] = __ntsc_timer_flags[at]!;
      hole = at;
    }
    at = (at + 1) & mask;
  }
  __ntsc_timer_ids[hole] = 0;
  __ntsc_timer_callbacks[hole] = undefined;
  __ntsc_timer_flags[hole] = 0;
}

/**
 * Weak hook: native:process fills it with process.emitWarning when it is woven
 * (the timers stay usable without process).
 */
function __ntsc_timers_hook_warning(message: string, type: string): void {}

/** Node's TIMEOUT_MAX: a longer delay is 1 ms, with a TimeoutOverflowWarning (lib/internal/timers.js). */
function __ntsc_timers_overflow(delayMs: number): number {
  __ntsc_timers_hook_warning(delayMs + " does not fit into a 32-bit signed integer.\nTimeout duration was set to 1.", "TimeoutOverflowWarning");
  return 1;
}

function __ntsc_timers_timeout_delay(delayMs?: number): number {
  if (delayMs === undefined) return 0;
  if (delayMs !== delayMs) return 0;
  if (delayMs < 0) return 0;
  if (delayMs > 2147483647) return __ntsc_timers_overflow(delayMs);
  return delayMs;
}

function __ntsc_timers_interval_delay(delayMs?: number): number {
  if (delayMs === undefined) return 1;
  if (!(delayMs > 0)) return 1;
  if (delayMs > 2147483647) return __ntsc_timers_overflow(delayMs);
  return delayMs;
}

function __ntsc_timers_id(timer: NativeTimeout | number): number {
  if (typeof timer === "number") return timer;
  return timer.valueOf();
}

function __ntsc_timers_cancel_id(id: number): void {
  __ntsc_timer_cancel_native(id);
  __ntsc_timers_delete_callback(id);
}

function __ntsc_timers_handle_unref(this: NativeTimeout): NativeTimeout {
  const at = __ntsc_timers_find_index(this.id);
  if (at >= 0 && (__ntsc_timer_flags[at]! & __NTSC_TIMER_UNREF) === 0) {
    __ntsc_timer_flags[at] = __ntsc_timer_flags[at]! + __NTSC_TIMER_UNREF;
    __ntsc_timers_unref_count += 1;
  }
  return this;
}

function __ntsc_timers_handle_ref(this: NativeTimeout): NativeTimeout {
  const at = __ntsc_timers_find_index(this.id);
  if (at >= 0 && (__ntsc_timer_flags[at]! & __NTSC_TIMER_UNREF) !== 0) {
    __ntsc_timer_flags[at] = __ntsc_timer_flags[at]! - __NTSC_TIMER_UNREF;
    __ntsc_timers_unref_count -= 1;
  }
  return this;
}

function __ntsc_timers_handle_has_ref(this: NativeTimeout): boolean {
  const at = __ntsc_timers_find_index(this.id);
  return at < 0 || (__ntsc_timer_flags[at]! & __NTSC_TIMER_UNREF) === 0;
}

function __ntsc_timers_handle_refresh(this: NativeTimeout): NativeTimeout {
  __ntsc_timer_refresh_native(this.id);
  return this;
}

function __ntsc_timers_handle_cancel(this: NativeTimeout): void {
  __ntsc_timers_cancel_id(this.id);
}

function __ntsc_timers_handle_value_of(this: NativeTimeout): number {
  return this.id;
}

// Timer handle — an interface + call-time factory, deliberately NOT a class:
// a module-scope class declaration allocates its class-metadata object inside
// the generated `main` (module init), which runs from `.init_array` on shared
// Android builds where the GC allocator is not serviceable yet (see the
// registry note above). The factory allocates only when a timer is created.
export interface NativeTimeout {
  readonly id: number;
  // Shared top-level functions (they read `this`): no allocation per handle.
  refresh: () => NativeTimeout;
  unref: () => NativeTimeout;
  ref: () => NativeTimeout;
  hasRef: () => boolean;
  close: () => void;
  cancel: () => void;
  valueOf: () => number;
}

function __ntsc_timers_make_handle(id: number): NativeTimeout {
  return {
    id: id,
    refresh: __ntsc_timers_handle_refresh,
    unref: __ntsc_timers_handle_unref,
    ref: __ntsc_timers_handle_ref,
    hasRef: __ntsc_timers_handle_has_ref,
    close: __ntsc_timers_handle_cancel,
    cancel: __ntsc_timers_handle_cancel,
    valueOf: __ntsc_timers_handle_value_of,
  };
}

/** Node's setTimeout(callback, delay, ...args): the extra arguments reach the callback. */
function __ntsc_timers_bind_args(callback: (...args: unknown[]) => void, args: unknown[]): () => void {
  if (args.length === 0) return callback as () => void;
  return (): void => { callback(...args); };
}

export function setTimeout(callback: (...args: never[]) => void, delayMs?: number, ...args: unknown[]): NativeTimeout {
  const delay = __ntsc_timers_timeout_delay(delayMs);
  const id = __ntsc_timer_reserve_native(delay | 0, 0);
  __ntsc_timers_store_callback(id, __ntsc_timers_bind_args(callback as (...args: unknown[]) => void, args), false);
  __ntsc_timer_arm_native(id);
  return __ntsc_timers_make_handle(id);
}

export function clearTimeout(timer: NativeTimeout | number): void {
  __ntsc_timers_cancel_id(__ntsc_timers_id(timer));
}

export function setInterval(callback: (...args: never[]) => void, delayMs?: number, ...args: unknown[]): NativeTimeout {
  const delay = __ntsc_timers_interval_delay(delayMs);
  const id = __ntsc_timer_reserve_native(delay | 0, 1);
  __ntsc_timers_store_callback(id, __ntsc_timers_bind_args(callback as (...args: unknown[]) => void, args), true);
  __ntsc_timer_arm_native(id);
  return __ntsc_timers_make_handle(id);
}

export function clearInterval(timer: NativeTimeout | number): void {
  __ntsc_timers_cancel_id(__ntsc_timers_id(timer));
}

// Weak hook: the feature's transform gives it a body (the async scheduler's
// drain) when the program has promise continuations; otherwise it stays empty.
function __ntsc_timers_hook_microtasks(): void {}

export function __ntsc_timers_drain_ready(): number {
  let drained = 0;
  let id = __ntsc_timer_pop_ready_native();
  while (id > 0) {
    if (__ntsc_timers_run_id(id) > 0) {
      drained += 1;
      // As in Node: the promise jobs a callback queued run before the next timer.
      __ntsc_timers_hook_microtasks();
    }
    id = __ntsc_timer_pop_ready_native();
  }
  return drained;
}

// A callback failed in the turn of a host. A weak hook, like the one above: the feature gives it a body when the host registered a function for it
// (`registerHostTickFunction`), and the other timers go on. Without one it ends the program, like any exception that nothing caught.
function __ntsc_timers_hook_failed(error: unknown): void { throw error; }

function __ntsc_timers_run_told(id: number): number {
  try { return __ntsc_timers_run_id(id); } catch (error) { __ntsc_timers_hook_failed(error); }
  return 1;
}

// How long a turn of a host goes on running timers: half of a frame of 60 Hz, the other half is for the frame itself.
const __NTSC_TIMERS_TURN_MS = 8;

// The turn of a host that also draws. A callback that arms the next one can always find it due, and would keep the screen still until the
// work ends: past the time of a turn the rest stays in the ready ring, where the thread of the host (`ntsc_timer_wait_ready_host`) sees it
// at once and asks for another turn. At least one runs, and what is due runs in the same order.
export function __ntsc_timers_drain_turn(): number {
  let id = __ntsc_timer_pop_ready_native();
  if (id <= 0) return 0;
  const began = __ntsc_timer_clock_native();
  let drained = 0;
  while (id > 0) {
    if (__ntsc_timers_run_told(id) > 0) {
      drained += 1;
      __ntsc_timers_hook_microtasks();
      if (((__ntsc_timer_clock_native() - began) & 0x3fffffff) >= __NTSC_TIMERS_TURN_MS) return drained;
    }
    id = __ntsc_timer_pop_ready_native();
  }
  return drained;
}

// Timers phase of the native:process loop (Node/libuv): a timer created while
// the phase runs waits for the next turn, after the poll and check phases, even
// when its delay already elapsed; the loop drains nextTick/promise jobs after
// each callback. Ids grow, so the last id stored when the phase begins bounds
// it. The turn of a host, above, is bounded by time.
let __ntsc_timers_deferred!: number[];
let __ntsc_timers_deferred_head = 0;
let __ntsc_timers_deferred_ready = false;
let __ntsc_timers_phase_limit = 0;
let __ntsc_timers_phase_end = 0;

function __ntsc_timers_run_id(id: number): number {
  const index = __ntsc_timers_find_index(id);
  if (index < 0) return 0;
  const callback = __ntsc_timer_callbacks[index];
  if ((__ntsc_timer_flags[index]! & __NTSC_TIMER_REPEATS) === 0) __ntsc_timers_delete_callback(id);
  if (callback === undefined) return 0;
  callback();
  return 1;
}

function __ntsc_timers_deferred_alive(): number {
  if (!__ntsc_timers_deferred_ready) return 0;
  return __ntsc_timers_deferred.length - __ntsc_timers_deferred_head;
}

export function __ntsc_timers_phase_begin(): void {
  __ntsc_timers_phase_limit = __ntsc_timers_last_id;
  __ntsc_timers_phase_end = __ntsc_timers_deferred_ready ? __ntsc_timers_deferred.length : 0;
}

/** Runs the next timer callback of the phase: 1 when one ran, 0 when the phase is over. */
export function __ntsc_timers_phase_next(): number {
  while (true) {
    let id = 0;
    if (__ntsc_timers_deferred_ready && __ntsc_timers_deferred_head < __ntsc_timers_phase_end) {
      id = __ntsc_timers_deferred[__ntsc_timers_deferred_head]!;
      __ntsc_timers_deferred_head += 1;
    } else {
      id = __ntsc_timer_pop_ready_native();
      if (id <= 0) {
        if (__ntsc_timers_deferred_alive() === 0) __ntsc_timers_deferred_ready = false;
        return 0;
      }
      if (id > __ntsc_timers_phase_limit) {
        if (!__ntsc_timers_deferred_ready) {
          __ntsc_timers_deferred = [];
          __ntsc_timers_deferred_head = 0;
          __ntsc_timers_phase_end = 0;
          __ntsc_timers_deferred_ready = true;
        }
        __ntsc_array_push_native(__ntsc_timers_deferred, id);
        continue;
      }
    }
    if (__ntsc_timers_run_id(id) > 0) return 1;
  }
}

/** Timers that keep the loop alive (the ones without a ref do not). */
export function __ntsc_timers_phase_active(): number {
  const active = __ntsc_timer_active_count_native() + __ntsc_timers_deferred_alive() - __ntsc_timers_unref_count;
  return active > 0 ? active : 0;
}

/** Every armed timer, with a ref or not: the poll must wake up for them. */
export function __ntsc_timers_phase_pending(): number {
  return __ntsc_timer_active_count_native() + __ntsc_timers_deferred_alive();
}

/** Blocks until a timer is ready, unless deferred timers are waiting for the next turn. */
export function __ntsc_timers_phase_wait(): void {
  if (__ntsc_timers_deferred_alive() > 0) return;
  __ntsc_timer_wait_ready_or_empty_native();
}

export function __ntsc_timers_run_until_idle(): number {
  let drained = 0;
  drained += __ntsc_timers_drain_ready();
  while (__ntsc_timers_phase_active() > 0) {
    __ntsc_timer_wait_ready_or_empty_native();
    drained += __ntsc_timers_drain_ready();
  }
  drained += __ntsc_timers_drain_ready();
  __ntsc_timer_shutdown_native();
  return drained;
}
