// `navigator.locks` as the browser has it: while one part of an app does something, no other one does it, in any process of the app.
import "native:string";
import { LockQueue } from "./locks-queue.ts";
import { system } from "./locks-system.ts";

export type LockMode = "exclusive" | "shared";
export interface Lock { readonly name: string; readonly mode: LockMode }
export interface LockOptions {
  /** Many can have a `shared` lock at the same time, and then nobody has an `exclusive` one, which is what there is without this. */
  mode?: LockMode;
  /** Without waiting: the callback gets `null` when somebody has the lock. */
  ifAvailable?: boolean;
  /** Gives up waiting. A lock that was given stays until its callback ends. */
  signal?: AbortSignal;
}
export interface LockManager {
  /** Runs `callback` with the lock of `name`, that lasts until its promise ends, and gives what it gives. Also the end of the process, of any kind, ends the lock. */
  request<T>(name: string, callback: (lock: Lock) => T | Promise<T>): Promise<T>;
  request<T>(name: string, options: LockOptions, callback: (lock: Lock | null) => T | Promise<T>): Promise<T>;
}

const queue = new LockQueue(system);

class Manager implements LockManager {
  request<T>(name: string, callback: (lock: Lock) => T | Promise<T>): Promise<T>;
  request<T>(name: string, options: LockOptions, callback: (lock: Lock | null) => T | Promise<T>): Promise<T>;
  async request<T>(name: string, given: LockOptions | ((lock: Lock) => T | Promise<T>), callback?: (lock: Lock | null) => T | Promise<T>): Promise<T> {
    const { mode = "exclusive", ifAvailable = false, signal }: LockOptions = typeof given === "function" ? {} : given;
    if (name.startsWith("-")) throw new DOMException("The name of a lock does not start with \"-\"", "NotSupportedError");
    if (signal !== undefined && ifAvailable) throw new DOMException("A request that does not wait has no signal to give up with", "NotSupportedError");
    signal?.throwIfAborted();
    const held = await queue.enter(name, mode === "shared", ifAvailable, signal);
    try {
      // It may have been given and given up in the same turn of the program.
      signal?.throwIfAborted();
      const lock: Lock = { name, mode };
      if (typeof given === "function") return await given(lock);
      if (callback === undefined) throw new TypeError("navigator.locks.request takes a callback");
      return await callback(held === undefined ? null : lock);
    } finally { held?.leave(); }
  }
}

export const locks: LockManager = new Manager();
