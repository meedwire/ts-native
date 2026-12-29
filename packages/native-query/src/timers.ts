import { Date } from "native:date";
import { clearInterval, clearTimeout, setInterval, setTimeout, type NativeTimeout } from "native:timers";

/** Where the timers and the hour come from, for a program that has its own (a test, a loop of a host). */
export interface TimeoutProvider<TId> {
  readonly setTimeout: (callback: () => void, delay: number) => TId;
  readonly clearTimeout: (id: TId) => void;
  readonly setInterval: (callback: () => void, delay: number) => TId;
  readonly clearInterval: (id: TId) => void;
  readonly now?: () => number;
}
export interface Timer {
  cancel(): void;
}

class SystemTimeout implements Timer {
  readonly #id: NativeTimeout;
  constructor(id: NativeTimeout) {
    this.#id = id;
  }
  cancel(): void {
    clearTimeout(this.#id);
  }
}
class SystemInterval implements Timer {
  readonly #id: NativeTimeout;
  constructor(id: NativeTimeout) {
    this.#id = id;
  }
  cancel(): void {
    clearInterval(this.#id);
  }
}

interface Clock {
  after(callback: () => void, delay: number): Timer;
  /** One that does not keep a program that has nothing else to do. */
  idle(callback: () => void, delay: number): Timer;
  every(callback: () => void, delay: number): Timer;
  now(): number;
}
class SystemClock implements Clock {
  after(callback: () => void, delay: number): Timer {
    return new SystemTimeout(setTimeout(callback, delay));
  }
  idle(callback: () => void, delay: number): Timer {
    return new SystemTimeout(setTimeout(callback, delay).unref());
  }
  every(callback: () => void, delay: number): Timer {
    return new SystemInterval(setInterval(callback, delay));
  }
  now(): number {
    return Date.now();
  }
}
class GivenClock<TId> implements Clock {
  readonly #from: TimeoutProvider<TId>;
  constructor(from: TimeoutProvider<TId>) {
    this.#from = from;
  }
  after(callback: () => void, delay: number): Timer {
    const from = this.#from, id = from.setTimeout(callback, delay);
    return { cancel: () => from.clearTimeout(id) };
  }
  idle(callback: () => void, delay: number): Timer {
    return this.after(callback, delay);
  }
  every(callback: () => void, delay: number): Timer {
    const from = this.#from, id = from.setInterval(callback, delay);
    return { cancel: () => from.clearInterval(id) };
  }
  now(): number {
    return this.#from.now?.() ?? Date.now();
  }
}

export class TimeoutManager {
  #clock: Clock = new SystemClock();
  setTimeoutProvider<TId>(provider: TimeoutProvider<TId>): void {
    this.#clock = new GivenClock<TId>(provider);
  }
  after(callback: () => void, delay: number): Timer {
    return this.#clock.after(callback, delay);
  }
  idle(callback: () => void, delay: number): Timer {
    return this.#clock.idle(callback, delay);
  }
  every(callback: () => void, delay: number): Timer {
    return this.#clock.every(callback, delay);
  }
  now(): number {
    return this.#clock.now();
  }
}
export const timeoutManager = new TimeoutManager();

/** Whether a time can be waited for: `Infinity` and what is not a time never end. */
export function isValidTimeout(value: number): boolean {
  return value >= 0 && value !== Infinity;
}
