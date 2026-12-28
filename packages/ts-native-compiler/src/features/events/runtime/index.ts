/**
 * native:events — Node's EventEmitter: any number of listeners per event and of
 * arguments per emit, `once`/`prepend*`, 'newListener'/'removeListener',
 * an 'error' emitted with no listener is thrown, max-listeners bookkeeping.
 * Event names are strings (ts-native has no symbols).
 */
import { __ntsc_array_push_native, __ntsc_async_is_task } from "native:ts";
import { __ntsc_errors_received as __ntsc_events_received } from "native:errors";

type __NtscEventListener = (...args: unknown[]) => void;

let __ntsc_events_default_max_listeners = 10;

class __NtscEventList {
  name: string;
  listeners: __NtscEventListener[];
  once: boolean[];
  constructor(name: string) {
    this.name = name;
    this.listeners = [];
    this.once = [];
  }
}

// Weak hook: the async feature gives it a body when the program has tasks (a
// listener can only return a promise then). It hands the rejection of the
// promise a listener returned to the emitter (captureRejections).
function __ntsc_events_hook_rejection(emitter: EventEmitter, result: unknown, eventName: string, args: unknown[]): void {}

export class EventEmitter {
  /** Node's `events.captureRejections`: the default of every emitter. */
  static captureRejections = false;
  /** `require("events").EventEmitter`: the class itself (set after the class). */
  static EventEmitter: unknown = undefined;
  __ntsc_events_lists: __NtscEventList[];
  __ntsc_events_max: number;
  /** This emitter's captureRejections option (undefined: EventEmitter.captureRejections). */
  __ntsc_events_capture: boolean | undefined;

  constructor(options?: { captureRejections?: boolean }) {
    this.__ntsc_events_lists = [];
    this.__ntsc_events_max = -1;
    this.__ntsc_events_capture = options === undefined ? undefined : options.captureRejections;
  }

  __ntsc_events_find(name: string): __NtscEventList | undefined {
    const lists = this.__ntsc_events_lists;
    let index = 0;
    while (index < lists.length) {
      const list = lists[index]!;
      if (list.name === name) return list;
      index += 1;
    }
    return undefined;
  }

  __ntsc_events_add(name: string, listener: __NtscEventListener, once: boolean, prepend: boolean): this {
    // 'newListener' runs before the listener is added, as in Node.
    if (this.__ntsc_events_find("newListener") !== undefined) this.emit("newListener", name, listener);
    let list = this.__ntsc_events_find(name);
    if (list === undefined) {
      list = new __NtscEventList(name);
      __ntsc_array_push_native(this.__ntsc_events_lists, list);
    }
    if (!prepend) {
      __ntsc_array_push_native(list.listeners, listener);
      __ntsc_array_push_native(list.once, once);
      return this;
    }
    const listeners: __NtscEventListener[] = [listener];
    const onces: boolean[] = [once];
    let index = 0;
    while (index < list.listeners.length) {
      __ntsc_array_push_native(listeners, list.listeners[index]!);
      __ntsc_array_push_native(onces, list.once[index]!);
      index += 1;
    }
    list.listeners = listeners;
    list.once = onces;
    return this;
  }

  /** Removes the last registration of `listener` (Node removes the most recent one). */
  __ntsc_events_remove(name: string, listener: __NtscEventListener): boolean {
    const list = this.__ntsc_events_find(name);
    if (list === undefined) return false;
    let found = -1;
    let index = list.listeners.length - 1;
    while (index >= 0) {
      if (list.listeners[index] === listener) {
        found = index;
        break;
      }
      index -= 1;
    }
    if (found < 0) return false;
    const listeners: __NtscEventListener[] = [];
    const onces: boolean[] = [];
    index = 0;
    while (index < list.listeners.length) {
      if (index !== found) {
        __ntsc_array_push_native(listeners, list.listeners[index]!);
        __ntsc_array_push_native(onces, list.once[index]!);
      }
      index += 1;
    }
    list.listeners = listeners;
    list.once = onces;
    return true;
  }

  on(eventName: string, listener: __NtscEventListener): this {
    return this.__ntsc_events_add(eventName, listener, false, false);
  }

  addListener(eventName: string, listener: __NtscEventListener): this {
    return this.__ntsc_events_add(eventName, listener, false, false);
  }

  prependListener(eventName: string, listener: __NtscEventListener): this {
    return this.__ntsc_events_add(eventName, listener, false, true);
  }

  once(eventName: string, listener: __NtscEventListener): this {
    return this.__ntsc_events_add(eventName, listener, true, false);
  }

  prependOnceListener(eventName: string, listener: __NtscEventListener): this {
    return this.__ntsc_events_add(eventName, listener, true, true);
  }

  removeListener(eventName: string, listener: __NtscEventListener): this {
    if (this.__ntsc_events_remove(eventName, listener) && this.__ntsc_events_find("removeListener") !== undefined) {
      this.emit("removeListener", eventName, listener);
    }
    return this;
  }

  off(eventName: string, listener: __NtscEventListener): this {
    return this.removeListener(eventName, listener);
  }

  removeAllListeners(eventName?: string): this {
    if (eventName === undefined) {
      this.__ntsc_events_lists = [];
      return this;
    }
    const list = this.__ntsc_events_find(eventName);
    if (list !== undefined) {
      list.listeners = [];
      list.once = [];
    }
    return this;
  }

  emit(eventName: string, ...args: unknown[]): boolean {
    const list = this.__ntsc_events_find(eventName);
    if (list === undefined || list.listeners.length === 0) {
      if (eventName === "error") {
        const error = args.length > 0 ? args[0] : undefined;
        if (typeof error === "object" && error !== null) throw error;
        throw new Error("Unhandled error. (" + error + ")");
      }
      return false;
    }
    if (list.listeners.length === 1) {
      const only = list.listeners[0]!;
      if (list.once[0]) this.removeListener(eventName, only);
      this.__ntsc_events_call(only, eventName, args);
      return true;
    }
    // Listeners added while emitting run on the next emit; removed ones still run now.
    const listeners: __NtscEventListener[] = [];
    let index = 0;
    while (index < list.listeners.length) {
      __ntsc_array_push_native(listeners, list.listeners[index]!);
      index += 1;
    }
    const onces: boolean[] = [];
    index = 0;
    while (index < list.once.length) {
      __ntsc_array_push_native(onces, list.once[index]!);
      index += 1;
    }
    index = 0;
    while (index < listeners.length) {
      const listener = listeners[index]!;
      if (onces[index]) this.removeListener(eventName, listener);
      this.__ntsc_events_call(listener, eventName, args);
      index += 1;
    }
    return true;
  }

  __ntsc_events_call(listener: __NtscEventListener, eventName: string, args: unknown[]): void {
    const result = listener.apply(this, args);
    if (__ntsc_async_is_task(result)) {
      const capture = this.__ntsc_events_capture;
      if (capture === true || (capture === undefined && EventEmitter.captureRejections)) {
        __ntsc_events_hook_rejection(this, result, eventName, args);
      }
    }
  }

  listenerCount(eventName: string, listener?: __NtscEventListener): number {
    const list = this.__ntsc_events_find(eventName);
    if (list === undefined) return 0;
    if (listener === undefined) return list.listeners.length;
    let count = 0;
    let index = 0;
    while (index < list.listeners.length) {
      if (list.listeners[index] === listener) count += 1;
      index += 1;
    }
    return count;
  }

  listeners(eventName: string): __NtscEventListener[] {
    const out: __NtscEventListener[] = [];
    const list = this.__ntsc_events_find(eventName);
    if (list === undefined) return out;
    let index = 0;
    while (index < list.listeners.length) {
      __ntsc_array_push_native(out, list.listeners[index]!);
      index += 1;
    }
    return out;
  }

  rawListeners(eventName: string): __NtscEventListener[] {
    return this.listeners(eventName);
  }

  eventNames(): string[] {
    const out: string[] = [];
    const lists = this.__ntsc_events_lists;
    let index = 0;
    while (index < lists.length) {
      const list = lists[index]!;
      if (list.listeners.length > 0) __ntsc_array_push_native(out, list.name);
      index += 1;
    }
    return out;
  }

  setMaxListeners(n: number): this {
    this.__ntsc_events_max = n;
    return this;
  }

  getMaxListeners(): number {
    return this.__ntsc_events_max < 0 ? __ntsc_events_default_max_listeners : this.__ntsc_events_max;
  }
}
EventEmitter.EventEmitter = EventEmitter;

export function listenerCount(emitter: EventEmitter, eventName: string): number {
  return emitter.listenerCount(eventName);
}

// Weak hook: the events feature gives it a body when the EventTarget runtime
// (event-target.ts) is woven; the listeners of an EventTarget, or null.
function __ntsc_events_hook_target_listeners(target: unknown, type: string): unknown[] | null {
  return null;
}

/**
 * Node's events.getEventListeners(emitterOrTarget, type): an EventEmitter's
 * listeners, or an EventTarget's (KNOWN_ISSUES §201).
 */
export function getEventListeners(emitter: unknown, eventName: string): unknown[] {
  if (emitter instanceof EventEmitter) return emitter.listeners(eventName);
  const listeners = __ntsc_events_hook_target_listeners(emitter, eventName);
  if (listeners !== null) return listeners;
  const error = new TypeError("The \"emitter\" argument must be an instance of EventEmitter or EventTarget. Received " + __ntsc_events_received(emitter));
  (error as unknown as Record<string, unknown>).code = "ERR_INVALID_ARG_TYPE";
  throw error;
}

export function setMaxListeners(n: number): void {
  __ntsc_events_default_max_listeners = n;
}

/**
 * `events.once(emitter, name)`: a promise of the arguments of the next `name`
 * event; an 'error' event first rejects it (unless `name` is 'error').
 */
export function once(emitter: EventEmitter, eventName: string): Promise<unknown[]> {
  return new Promise<unknown[]>((resolve, reject) => {
    const onError = (...args: unknown[]): void => {
      emitter.removeListener(eventName, onEvent);
      reject(args.length > 0 ? args[0] : undefined);
    };
    const onEvent = (...args: unknown[]): void => {
      if (eventName !== "error") emitter.removeListener("error", onError);
      resolve(args);
    };
    emitter.once(eventName, onEvent);
    if (eventName !== "error") emitter.once("error", onError);
  });
}

export default EventEmitter;
