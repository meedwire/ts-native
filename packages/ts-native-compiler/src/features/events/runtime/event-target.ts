/**
 * Node's EventTarget, Event, CustomEvent, DOMException, AbortSignal and
 * AbortController (lib/internal/event_target.js, lib/internal/abort_controller.js,
 * lib/internal/per_context/domexception.js): the globals of those names,
 * woven only when the program names one (KNOWN_ISSUES §201). Listeners keep
 * Node's order and rules: one per (listener, capture), `once`, `passive`,
 * `signal` removal, an object with handleEvent, a throwing listener reported
 * as an uncaught exception on the next tick, the `on<event>` handler kept in
 * its place. Top-level names carry the __ntsc_events_ prefix.
 */
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api, __ntsc_perf_now_native } from "native:ts";
import { __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_process_emit_warning, __ntsc_process_queue_tick } from "native:process";
import { setTimeout as __ntsc_events_set_timeout } from "native:timers";

function __ntsc_events_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_events_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

/** Node's ERR_MISSING_ARGS: 'The "a" and "b" arguments must be specified'. */
function __ntsc_events_missing_args(names: string[]): TypeError {
  let list = "";
  let index = 0;
  while (index < names.length) {
    if (index > 0) list += index === names.length - 1 ? " and " : ", ";
    list += "\"" + names[index]! + "\"";
    index += 1;
  }
  const error = new TypeError("The " + list + " argument" + (names.length > 1 ? "s" : "") + " must be specified");
  __ntsc_events_set(error, "code", "ERR_MISSING_ARGS");
  return error;
}

export class __ntsc_events_Event {
  static readonly NONE = 0;
  static readonly CAPTURING_PHASE = 1;
  static readonly AT_TARGET = 2;
  static readonly BUBBLING_PHASE = 3;
  __ntsc_type: string;
  __ntsc_bubbles: boolean;
  __ntsc_cancelable: boolean;
  __ntsc_composed: boolean;
  __ntsc_default_prevented: boolean;
  __ntsc_timestamp: number;
  __ntsc_propagation_stopped: boolean;
  /** stopImmediatePropagation (Node's kStop). */
  __ntsc_stop: boolean;
  __ntsc_target: unknown;
  __ntsc_dispatching: boolean;
  __ntsc_in_passive: boolean;
  __ntsc_trusted: boolean;

  constructor(...args: unknown[]) {
    if (args.length === 0) throw __ntsc_events_missing_args(["type"]);
    const options = args.length > 1 ? args[1] : undefined;
    if (options !== null && options !== undefined && (typeof options !== "object" || Array.isArray(options))) {
      throw __ntsc_errors_invalid_arg_type("options", "of type object", options);
    }
    this.__ntsc_type = "" + args[0];
    this.__ntsc_bubbles = !!__ntsc_events_option(options, "bubbles");
    this.__ntsc_cancelable = !!__ntsc_events_option(options, "cancelable");
    this.__ntsc_composed = !!__ntsc_events_option(options, "composed");
    this.__ntsc_default_prevented = false;
    // Node: performance.now(), ms since the time origin.
    this.__ntsc_timestamp = __ntsc_perf_now_native();
    this.__ntsc_propagation_stopped = false;
    this.__ntsc_stop = false;
    this.__ntsc_target = null;
    this.__ntsc_dispatching = false;
    this.__ntsc_in_passive = false;
    this.__ntsc_trusted = false;
  }

  initEvent(...args: unknown[]): void {
    if (args.length === 0) throw __ntsc_events_missing_args(["type"]);
    if (this.__ntsc_dispatching) return;
    this.__ntsc_type = "" + args[0];
    this.__ntsc_bubbles = !!args[1];
    this.__ntsc_cancelable = !!args[2];
  }

  stopImmediatePropagation(): void {
    this.stopPropagation();
    this.__ntsc_stop = true;
  }

  preventDefault(): void {
    if (!this.__ntsc_cancelable || this.__ntsc_in_passive) return;
    this.__ntsc_default_prevented = true;
  }

  get target(): unknown { return this.__ntsc_target; }
  get currentTarget(): unknown { return this.__ntsc_dispatching ? this.__ntsc_target : null; }
  get srcElement(): unknown { return this.__ntsc_target; }
  get type(): string { return this.__ntsc_type; }
  get cancelable(): boolean { return this.__ntsc_cancelable; }
  get defaultPrevented(): boolean { return this.__ntsc_cancelable && this.__ntsc_default_prevented; }
  get timeStamp(): number { return this.__ntsc_timestamp; }
  get isTrusted(): boolean { return this.__ntsc_trusted; }
  get bubbles(): boolean { return this.__ntsc_bubbles; }
  get composed(): boolean { return this.__ntsc_composed; }
  get eventPhase(): number { return this.__ntsc_dispatching ? 2 : 0; }

  composedPath(): unknown[] {
    return this.__ntsc_dispatching ? [this.__ntsc_target] : [];
  }

  get returnValue(): boolean { return !this.__ntsc_cancelable || !this.__ntsc_default_prevented; }
  set returnValue(value: boolean) {
    if (!value && this.__ntsc_cancelable && !this.__ntsc_in_passive) this.__ntsc_default_prevented = true;
  }

  get cancelBubble(): boolean { return this.__ntsc_propagation_stopped; }
  set cancelBubble(value: boolean) {
    if (value) this.__ntsc_propagation_stopped = true;
  }

  stopPropagation(): void {
    this.__ntsc_propagation_stopped = true;
  }
}

export class __ntsc_events_CustomEvent extends __ntsc_events_Event {
  __ntsc_detail: unknown;

  constructor(...args: unknown[]) {
    if (args.length === 0) throw __ntsc_events_missing_args(["type"]);
    super(args[0], args.length > 1 ? args[1] : undefined);
    const detail = __ntsc_events_option(args.length > 1 ? args[1] : undefined, "detail");
    this.__ntsc_detail = detail === undefined ? null : detail;
  }

  get detail(): unknown { return this.__ntsc_detail; }
}

/** The legacy codes DOMException names carry (WebIDL). */
const __ntsc_events_DOM_EXCEPTION_CODES: { name: string; code: number }[] = [
  { name: "IndexSizeError", code: 1 }, { name: "DOMStringSizeError", code: 2 }, { name: "HierarchyRequestError", code: 3 },
  { name: "WrongDocumentError", code: 4 }, { name: "InvalidCharacterError", code: 5 }, { name: "NoDataAllowedError", code: 6 },
  { name: "NoModificationAllowedError", code: 7 }, { name: "NotFoundError", code: 8 }, { name: "NotSupportedError", code: 9 },
  { name: "InUseAttributeError", code: 10 }, { name: "InvalidStateError", code: 11 }, { name: "SyntaxError", code: 12 },
  { name: "InvalidModificationError", code: 13 }, { name: "NamespaceError", code: 14 }, { name: "InvalidAccessError", code: 15 },
  { name: "ValidationError", code: 16 }, { name: "TypeMismatchError", code: 17 }, { name: "SecurityError", code: 18 },
  { name: "NetworkError", code: 19 }, { name: "AbortError", code: 20 }, { name: "URLMismatchError", code: 21 },
  { name: "QuotaExceededError", code: 22 }, { name: "TimeoutError", code: 23 }, { name: "InvalidNodeTypeError", code: 24 },
  { name: "DataCloneError", code: 25 },
];

/** Node's DOMException(message, nameOrOptions): an Error whose code comes from its name. */
export class __ntsc_events_DOMException extends Error {
  code: number;

  constructor(message?: unknown, options?: unknown) {
    super(message === undefined ? "" : "" + message);
    let name = "Error";
    if (options !== null && options !== undefined && typeof options === "object") {
      name = "" + __ntsc_events_option(options, "name");
      const cause = __ntsc_events_option(options, "cause");
      if (cause !== undefined) __ntsc_events_set(this, "cause", cause);
    } else if (options !== undefined) {
      name = "" + options;
    }
    this.name = name;
    let code = 0;
    let index = 0;
    while (index < __ntsc_events_DOM_EXCEPTION_CODES.length) {
      if (__ntsc_events_DOM_EXCEPTION_CODES[index]!.name === name) code = __ntsc_events_DOM_EXCEPTION_CODES[index]!.code;
      index += 1;
    }
    this.code = code;
  }
}

type __NtscEventCallback = (this: unknown, event: unknown) => unknown;

/** One registration (Node's Listener): in a list per type, in the order added. */
class __NtscEventListenerEntry {
  listener: unknown;
  capture: boolean;
  once: boolean;
  passive: boolean;
  /** An internal listener that runs even after stopImmediatePropagation (the signal's own). */
  resist: boolean;
  removed: boolean;

  constructor(listener: unknown, capture: boolean, once: boolean, passive: boolean, resist: boolean) {
    this.listener = listener;
    this.capture = capture;
    this.once = once;
    this.passive = passive;
    this.resist = resist;
    this.removed = false;
  }
}

class __NtscEventListenerList {
  type: string;
  /** In the order added; a removed entry stays (marked) until no dispatch walks the list. */
  entries: __NtscEventListenerEntry[];
  resist: boolean;
  dispatching: number;

  constructor(type: string) {
    this.type = type;
    this.entries = [];
    this.resist = false;
    this.dispatching = 0;
  }

  compact(): void {
    if (this.dispatching > 0) return;
    const kept: __NtscEventListenerEntry[] = [];
    let index = 0;
    while (index < this.entries.length) {
      if (!this.entries[index]!.removed) __ntsc_array_push_native(kept, this.entries[index]!);
      index += 1;
    }
    this.entries = kept;
  }
}

/** The `on<event>` handler of a target (Node's kHandlers): the function, or null. */
class __NtscEventHandlerSlot {
  type: string;
  handler: unknown;
  /** The listener that calls `handler`, registered once in the place the handler was first set. */
  wrapper: unknown;

  constructor(type: string, handler: unknown, wrapper: unknown) {
    this.type = type;
    this.handler = handler;
    this.wrapper = wrapper;
  }
}

/** Node's emitUncaughtException: a listener's error is thrown on the next tick. */
function __ntsc_events_uncaught(error: unknown): void {
  __ntsc_process_queue_tick((): void => { throw error; }, []);
}

export class __ntsc_events_EventTarget {
  __ntsc_events_target_lists: __NtscEventListenerList[];
  __ntsc_events_handlers: __NtscEventHandlerSlot[];

  constructor() {
    this.__ntsc_events_target_lists = [];
    this.__ntsc_events_handlers = [];
  }

  __ntsc_list(type: string, create: boolean): __NtscEventListenerList | null {
    let index = 0;
    while (index < this.__ntsc_events_target_lists.length) {
      const list = this.__ntsc_events_target_lists[index]!;
      if (list.type === type) return list;
      index += 1;
    }
    if (!create) return null;
    const list = new __NtscEventListenerList(type);
    __ntsc_array_push_native(this.__ntsc_events_target_lists, list);
    return list;
  }

  /** The live (not removed) listeners of `type`, in order (events.getEventListeners). */
  __ntsc_listeners(type: string): unknown[] {
    const out: unknown[] = [];
    const list = this.__ntsc_list(type, false);
    if (list === null) return out;
    let index = 0;
    while (index < list.entries.length) {
      const entry = list.entries[index]!;
      if (!entry.removed) __ntsc_array_push_native(out, entry.listener);
      index += 1;
    }
    return out;
  }

  addEventListener(...args: unknown[]): void {
    if (args.length < 2) throw __ntsc_events_missing_args(["type", "listener"]);
    const type = "" + args[0];
    const listener = args[1];
    const options = args.length > 2 ? args[2] : undefined;
    this.__ntsc_add(type, listener, options, false);
  }

  /** addEventListener with Node's internal kResistStopPropagation (the signal's own listeners). */
  __ntsc_add(type: string, listener: unknown, options: unknown, resist: boolean): void {
    let once = false;
    let capture = false;
    let passive = false;
    if (typeof options === "boolean") capture = options;
    else if (options !== undefined && options !== null) {
      if (typeof options !== "object" && typeof options !== "function") {
        throw __ntsc_errors_invalid_arg_type("options", "of type object", options);
      }
      once = !!__ntsc_events_option(options, "once");
      capture = !!__ntsc_events_option(options, "capture");
      passive = !!__ntsc_events_option(options, "passive");
      const signal = __ntsc_events_option(options, "signal");
      if (signal !== undefined && !(signal instanceof __ntsc_events_AbortSignal)) {
        throw __ntsc_errors_invalid_arg_type("options.signal", "an instance of AbortSignal", signal);
      }
      if (signal instanceof __ntsc_events_AbortSignal) {
        if (signal.aborted) return;
        signal.__ntsc_add("abort", (): void => { this.__ntsc_remove(type, listener, capture); }, { once: true }, true);
      }
    }
    if (!__ntsc_events_valid_listener(listener)) {
      const warning = new Error("addEventListener called with " + listener + " which has no effect.");
      warning.name = "AddEventListenerArgumentTypeWarning";
      __ntsc_events_set(warning, "target", this);
      __ntsc_events_set(warning, "type", type);
      __ntsc_events_emit_warning(warning);
      return;
    }
    const list = this.__ntsc_list(type, true)!;
    let index = 0;
    while (index < list.entries.length) {
      const entry = list.entries[index]!;
      // Duplicate (same listener and capture): ignored.
      if (!entry.removed && entry.listener === listener && entry.capture === capture) return;
      index += 1;
    }
    __ntsc_array_push_native(list.entries, new __NtscEventListenerEntry(listener, capture, once, passive, resist));
    if (resist) list.resist = true;
  }

  removeEventListener(...args: unknown[]): void {
    if (args.length < 2) throw __ntsc_events_missing_args(["type", "listener"]);
    const listener = args[1];
    if (!__ntsc_events_valid_listener(listener)) return;
    const options = args.length > 2 ? args[2] : undefined;
    const capture = typeof options === "boolean" ? options : __ntsc_events_option(options, "capture") === true;
    this.__ntsc_remove("" + args[0], listener, capture);
  }

  __ntsc_remove(type: string, listener: unknown, capture: boolean): void {
    const list = this.__ntsc_list(type, false);
    if (list === null) return;
    let index = 0;
    while (index < list.entries.length) {
      const entry = list.entries[index]!;
      if (!entry.removed && entry.listener === listener && entry.capture === capture) {
        entry.removed = true;
        break;
      }
      index += 1;
    }
    list.compact();
  }

  dispatchEvent(...args: unknown[]): boolean {
    if (args.length < 1) throw __ntsc_events_missing_args(["event"]);
    const event = args[0];
    if (!(event instanceof __ntsc_events_Event)) throw __ntsc_errors_invalid_arg_type("event", "an instance of Event", event);
    if (event.__ntsc_dispatching) {
      const error = new Error("The event \"" + event.type + "\" is already being dispatched");
      __ntsc_events_set(error, "code", "ERR_EVENT_RECURSION");
      throw error;
    }
    event.__ntsc_target = this;
    event.__ntsc_dispatching = true;
    const list = this.__ntsc_list(event.type, false);
    if (list !== null) {
      // Node walks its list as it is: one removed meanwhile is skipped, one added is reached.
      list.dispatching += 1;
      let index = 0;
      while (index < list.entries.length) {
        const entry = list.entries[index]!;
        index += 1;
        if (event.__ntsc_stop && !list.resist && !entry.passive) break;
        if (entry.removed || (event.__ntsc_stop && !entry.resist)) continue;
        if (entry.once) entry.removed = true;
        const listener = entry.listener;
        try {
          if (entry.passive) event.__ntsc_in_passive = true;
          let result: unknown = undefined;
          if (typeof listener === "function") {
            result = (listener as __NtscEventCallback).call(this, event);
            // Node clears kIsBeingDispatched after each listener: the next ones see eventPhase 0.
            event.__ntsc_dispatching = false;
          } else {
            const handleEvent = __ntsc_events_option(listener, "handleEvent");
            if (typeof handleEvent === "function") result = (handleEvent as __NtscEventCallback).call(listener, event);
            event.__ntsc_dispatching = false;
          }
          __ntsc_events_watch_result(result);
        } catch (error) {
          __ntsc_events_uncaught(error);
        } finally {
          event.__ntsc_in_passive = false;
        }
      }
      list.dispatching -= 1;
      list.compact();
    }
    event.__ntsc_dispatching = false;
    return event.defaultPrevented !== true;
  }

  /** Node's defineEventHandler getter: the `on<type>` function, or null. */
  __ntsc_get_handler(type: string): unknown {
    let index = 0;
    while (index < this.__ntsc_events_handlers.length) {
      const slot = this.__ntsc_events_handlers[index]!;
      if (slot.type === type) return slot.handler === undefined ? null : slot.handler;
      index += 1;
    }
    return null;
  }

  /**
   * Node's defineEventHandler setter: the first value registers a listener that
   * calls whatever handler is set when the event comes; later values only swap it.
   */
  __ntsc_set_handler(type: string, value: unknown): void {
    let index = 0;
    while (index < this.__ntsc_events_handlers.length) {
      const slot = this.__ntsc_events_handlers[index]!;
      if (slot.type === type) {
        slot.handler = value;
        return;
      }
      index += 1;
    }
    const slot = new __NtscEventHandlerSlot(type, value, null);
    const wrapper = (event: unknown): unknown => {
      const handler = slot.handler;
      if (typeof handler === "function") return (handler as __NtscEventCallback).call(this, event);
      return undefined;
    };
    slot.wrapper = wrapper;
    __ntsc_array_push_native(this.__ntsc_events_handlers, slot);
    this.__ntsc_add(type, wrapper, undefined, false);
  }
}

/** Node's validateEventListener: a function, an object (handleEvent read lazily), or nullish (no effect). */
function __ntsc_events_valid_listener(listener: unknown): boolean {
  if (typeof listener === "function") return true;
  if (listener === null || listener === undefined) return false;
  if (typeof listener === "object") return true;
  throw __ntsc_errors_invalid_arg_type("listener", "an instance of EventListener", listener);
}

/** A listener that returned a promise: its rejection is an uncaught exception (Node's addCatch). */
function __ntsc_events_watch_result(result: unknown): void {
  if (result === undefined || result === null || typeof result !== "object") return;
  const then = __ntsc_events_option(result, "then");
  if (typeof then !== "function") return;
  (then as (this: unknown, onFulfilled: unknown, onRejected: unknown) => unknown).call(result, undefined, (error: unknown): void => {
    __ntsc_events_uncaught(error);
  });
}

function __ntsc_events_emit_warning(warning: Error): void {
  __ntsc_process_emit_warning(warning);
}

/** Node's DOMException("This operation was aborted", "AbortError"): the default abort reason. */
function __ntsc_events_abort_reason(): __ntsc_events_DOMException {
  return new __ntsc_events_DOMException("This operation was aborted", "AbortError");
}

/** Lets only the runtime construct an AbortSignal (Node's kDontThrowSymbol). */
let __ntsc_events_signal_construction = false;

export class __ntsc_events_AbortSignal extends __ntsc_events_EventTarget {
  __ntsc_aborted: boolean;
  __ntsc_reason: unknown;
  /** Signals made by AbortSignal.any() from this one: aborted with it. */
  __ntsc_dependants: __ntsc_events_AbortSignal[];

  constructor() {
    if (!__ntsc_events_signal_construction) {
      const error = new TypeError("Illegal constructor");
      __ntsc_events_set(error, "code", "ERR_ILLEGAL_CONSTRUCTOR");
      throw error;
    }
    super();
    this.__ntsc_aborted = false;
    this.__ntsc_reason = undefined;
    this.__ntsc_dependants = [];
  }

  get aborted(): boolean { return this.__ntsc_aborted; }
  get reason(): unknown { return this.__ntsc_reason; }

  get onabort(): unknown { return this.__ntsc_get_handler("abort"); }
  set onabort(value: unknown) { this.__ntsc_set_handler("abort", value); }

  throwIfAborted(): void {
    if (this.__ntsc_aborted) throw this.__ntsc_reason;
  }

  static abort(...args: unknown[]): __ntsc_events_AbortSignal {
    const signal = __ntsc_events_new_signal();
    signal.__ntsc_aborted = true;
    signal.__ntsc_reason = args.length > 0 && args[0] !== undefined ? args[0] : __ntsc_events_abort_reason();
    return signal;
  }

  /** Node's AbortSignal.timeout(delay): aborted with a TimeoutError after `delay` ms. */
  static timeout(delay: unknown): __ntsc_events_AbortSignal {
    if (typeof delay !== "number") throw __ntsc_errors_invalid_arg_type("delay", "of type number", delay);
    if (Math.floor(delay) !== delay || delay < 0 || delay > 4294967295) {
      const error = new RangeError("The value of \"delay\" is out of range. It must be >= 0 && <= 4294967295. Received " + delay);
      __ntsc_events_set(error, "code", "ERR_OUT_OF_RANGE");
      throw error;
    }
    const signal = __ntsc_events_new_signal();
    // Node's setWeakAbortSignalTimeout: an unref'd timer, so it does not keep the process alive.
    const timer = __ntsc_events_set_timeout((): void => {
      __ntsc_events_abort_signal(signal, new __ntsc_events_DOMException("The operation was aborted due to timeout", "TimeoutError"));
    }, delay);
    timer.unref();
    return signal;
  }

  /** Node's AbortSignal.any(signals): aborted when the first of them is, with its reason. */
  static any(signals: unknown): __ntsc_events_AbortSignal {
    if (!Array.isArray(signals)) throw __ntsc_errors_invalid_arg_type("signals", "an instance of Array", signals);
    const list = signals as unknown[];
    let index = 0;
    while (index < list.length) {
      if (!(list[index] instanceof __ntsc_events_AbortSignal)) {
        throw __ntsc_errors_invalid_arg_type("signals[" + index + "]", "an instance of AbortSignal", list[index]);
      }
      index += 1;
    }
    const result = __ntsc_events_new_signal();
    index = 0;
    while (index < list.length) {
      const source = list[index] as __ntsc_events_AbortSignal;
      if (source.__ntsc_aborted) {
        result.__ntsc_aborted = true;
        result.__ntsc_reason = source.__ntsc_reason;
        return result;
      }
      __ntsc_array_push_native(source.__ntsc_dependants, result);
      index += 1;
    }
    return result;
  }
}

function __ntsc_events_new_signal(): __ntsc_events_AbortSignal {
  __ntsc_events_signal_construction = true;
  try { return new __ntsc_events_AbortSignal(); }
  finally { __ntsc_events_signal_construction = false; }
}

/** Node's runAbort: a trusted 'abort' Event dispatched on the signal. */
function __ntsc_events_run_abort(signal: __ntsc_events_AbortSignal): void {
  const event = new __ntsc_events_Event("abort");
  event.__ntsc_trusted = true;
  signal.dispatchEvent(event);
}

/** Node's abortSignal(signal, reason): aborted once; its dependants abort with it, after it. */
export function __ntsc_events_abort_signal(signal: __ntsc_events_AbortSignal, reason: unknown): void {
  if (signal.__ntsc_aborted) return;
  signal.__ntsc_aborted = true;
  signal.__ntsc_reason = reason;
  const dependants: __ntsc_events_AbortSignal[] = [];
  let index = 0;
  while (index < signal.__ntsc_dependants.length) {
    const dependant = signal.__ntsc_dependants[index]!;
    if (!dependant.__ntsc_aborted) {
      dependant.__ntsc_aborted = true;
      dependant.__ntsc_reason = reason;
      __ntsc_array_push_native(dependants, dependant);
    }
    index += 1;
  }
  __ntsc_events_run_abort(signal);
  index = 0;
  while (index < dependants.length) {
    __ntsc_events_run_abort(dependants[index]!);
    index += 1;
  }
}

export class __ntsc_events_AbortController {
  __ntsc_signal: __ntsc_events_AbortSignal | null;

  constructor() {
    this.__ntsc_signal = null;
  }

  get signal(): __ntsc_events_AbortSignal {
    if (this.__ntsc_signal === null) this.__ntsc_signal = __ntsc_events_new_signal();
    return this.__ntsc_signal;
  }

  abort(...args: unknown[]): void {
    const reason = args.length > 0 && args[0] !== undefined ? args[0] : __ntsc_events_abort_reason();
    __ntsc_events_abort_signal(this.signal, reason);
  }
}

/** events.getEventListeners for an EventTarget (the hook native:events calls). */
export function __ntsc_events_target_listeners(target: unknown, type: string): unknown[] | null {
  if (!(target instanceof __ntsc_events_EventTarget)) return null;
  return target.__ntsc_listeners(type);
}


// --- what the other runtimes ask of a signal (their weak hooks, filled by the events feature) ---

/** -1: `signal` is no AbortSignal (Node's validateAbortSignal fails); 0: not aborted; 1: aborted. */
export function __ntsc_events_signal_state(signal: unknown): number {
  if (!(signal instanceof __ntsc_events_AbortSignal)) return -1;
  return signal.__ntsc_aborted ? 1 : 0;
}

export function __ntsc_events_signal_reason(signal: unknown): unknown {
  return signal instanceof __ntsc_events_AbortSignal ? signal.__ntsc_reason : undefined;
}

/**
 * Node's addAbortListener for a signal not yet aborted: `listener` once on
 * 'abort' (resisting stopImmediatePropagation, as Node's own); the function
 * that removes it.
 */
export function __ntsc_events_on_abort(signal: unknown, listener: () => void): () => void {
  if (!(signal instanceof __ntsc_events_AbortSignal)) return (): void => {};
  const handler = (): void => { listener(); };
  signal.__ntsc_add("abort", handler, { once: true }, true);
  return (): void => { signal.__ntsc_remove("abort", handler, false); };
}
