// The state kept from one run of the program to the next, in a storage that the app gives.
import { console } from "native:console";
import { JSON } from "native:json";
import type { JsonReader } from "native:json";
import { Set } from "native:set";
import { localStorage } from "@meedwire/native-app/local-storage";
import type { Change, SetState, StateCreator, StoreMutatorList, Whole } from "./index.ts";
import type { KeptForm } from "./kept-form.ts";

export interface StateStorage<R = unknown> {
  getItem: (name: string) => string | null | Promise<string | null>;
  setItem: (name: string, value: string) => R;
  removeItem: (name: string) => R;
}
export interface StorageValue<S> { state: S; version?: number }
export interface PersistStorage<S, R = unknown> {
  getItem: (name: string) => StorageValue<S> | null | Promise<StorageValue<S> | null>;
  setItem: (name: string, value: StorageValue<S>) => R;
  removeItem: (name: string) => R;
}
export interface PersistOptions<S, PersistedState = S, PersistReturn = unknown> {
  /** The name it has in the storage, which no other store uses. */
  name: string;
  /** Left out, it is the `localStorage` of the app. Written and `undefined`, nothing is kept and each change warns. */
  storage?: PersistStorage<PersistedState, PersistReturn> | undefined;
  /** The part of the state to keep. */
  partialize?: (state: S) => PersistedState;
  /** Called before the state is read; what it returns is called after, with the state or with the error. */
  onRehydrateStorage?: (state: S) => ((state?: S, error?: unknown) => void) | void;
  /** What was kept by another version goes through `migrate`, or is not used. */
  version?: number;
  migrate?: (persistedState: unknown, version: number) => PersistedState | Promise<PersistedState>;
  /** How what was kept and the state of now become one; without it, the fields that were kept take the place of the others. */
  merge?: (persistedState: unknown, currentState: S) => S;
  /** The storage is read only by `persist.rehydrate()`. */
  skipHydration?: boolean;
}

type Write<T, U> = Omit<T, keyof U> & U;
interface PersistApi<T, P, R> {
  setOptions: (options: Partial<PersistOptions<T, P, R>>) => void;
  clearStorage: () => void;
  rehydrate: () => Promise<void> | void;
  hasHydrated: () => boolean;
  onHydrate: (listener: (state: T) => void) => () => void;
  onFinishHydration: (listener: (state: T) => void) => () => void;
  getOptions: () => Partial<PersistOptions<T, P, R>>;
}
type WithPersist<S, P, R> = S extends {
  getState: () => infer T;
  setState: { (...args: infer Partially): infer PartiallyResult; (...args: infer Wholly): infer WhollyResult };
} ? Write<S, {
  setState: { (...args: Partially): PartiallyResult | R; (...args: Wholly): WhollyResult | R };
  persist: PersistApi<T, P, R>;
}> : never;

declare module "./index.ts" {
  interface StoreMutators<S, A> { "zustand/persist": WithPersist<S, A, unknown> }
}

interface JSONStorageOptions {
  reviver?: (key: string, value: unknown) => unknown;
  replacer?: (key: string, value: unknown) => unknown;
}

/** What a text that was kept holds: `null` is nothing kept. */
function readKept(text: string | null, reviver: JSONStorageOptions["reviver"]): StorageValue<unknown> | null {
  if (text === null) return null;
  const kept: unknown = reviver === undefined ? JSON.parse(text) : JSON.parse(text, reviver);
  if (kept === null) return null;
  if (typeof kept !== "object") return { state: undefined };
  const state: unknown = "state" in kept ? kept.state : undefined, version: unknown = "version" in kept ? kept.version : undefined;
  return typeof version === "number" ? { state, version } : { state };
}

/** A storage of texts holding states as JSON. It is `undefined` when there is no storage: `getStorage` threw. */
export function createJSONStorage<S, R = unknown>(getStorage: () => StateStorage<R>, options?: JSONStorageOptions): PersistStorage<S, unknown> | undefined;
export function createJSONStorage(getStorage: () => StateStorage, options?: JSONStorageOptions): PersistStorage<unknown> | undefined {
  let storage: StateStorage;
  try { storage = getStorage(); } catch { return undefined; }
  const reviver = options?.reviver, replacer = options?.replacer;
  return {
    getItem: (name) => {
      const text = storage.getItem(name);
      return text instanceof Promise ? text.then((later) => readKept(later, reviver)) : readKept(text, reviver);
    },
    setItem: (name, value) => storage.setItem(name, replacer === undefined ? JSON.stringify(value) : JSON.stringify(value, replacer)),
    removeItem: (name) => storage.removeItem(name),
  };
}

/** The `localStorage` of the app, or nothing in a program that has none: one that is not an app, or the work of an app in the background. */
function ofTheApp(): PersistStorage<unknown> | undefined {
  try {
    // Asked for here, it opens here: a storage that cannot be opened is a warning, and the state goes on in memory.
    void localStorage.length;
  } catch (error) {
    console.warn(`[zustand persist middleware] ${error instanceof Error ? error.message : "localStorage is not available"}`);
    return undefined;
  }
  return createJSONStorage(() => localStorage);
}

function takesPlace<T>(change: Change<T>, replace: boolean | undefined): change is Whole<T> { return replace === true; }
/** Gives to `set` what another `setState` was given. */
function pass<T>(set: SetState<T>, change: Change<T>, replace: boolean | undefined): void {
  if (takesPlace(change, replace)) set(change, true);
  else set(change, replace === undefined ? undefined : false);
}
/** What was kept over the state of now, field by field. */
function mergeFields<T>(kept: unknown, current: T): T {
  return typeof kept === "object" && kept !== null ? { ...current, ...kept } : { ...current };
}
/** NEXT with the value: now, or when the promise of it is kept. */
function after<A, B>(value: A | Promise<A>, next: (value: A) => B | Promise<B>): B | Promise<B> {
  return value instanceof Promise ? value.then(next) : next(value);
}
interface Kept { state: unknown; migrated: boolean }

/** Throws when a field of what was kept is not of its type in the state. A field that is missing, or that the state no longer has, is fine. */
function checkForm(name: string, kept: unknown, read: JsonReader<unknown> | undefined): void {
  if (read === undefined || typeof kept !== "object" || kept === null) return;
  try { read(JSON.stringify(kept)); } catch (error) {
    console.error(`[zustand persist middleware] What was kept as '${name}' does not have the form of the state and was not used`);
    throw error;
  }
}

/**
 * Keeps the state in a storage, and starts from what is there. `read` is put by the compiler: with it, what this same version kept is compared with the type of
 * the state before it is used. What goes through `migrate` or a `merge` of the app is theirs to check.
 */
export function persist<T, Mps extends StoreMutatorList = [], Mcs extends StoreMutatorList = [], U = T>(
  create: StateCreator<T, [...Mps, ["zustand/persist", unknown]], Mcs>, options: PersistOptions<T, U>, read?: JsonReader<KeptForm<T>>,
): StateCreator<T, Mps, [["zustand/persist", U], ...Mcs]>;
export function persist<T>(create: StateCreator<T, [], StoreMutatorList>, given: PersistOptions<T, unknown>, read?: JsonReader<unknown>): StateCreator<T, [], StoreMutatorList> {
  return (set, get, store) => {
    let options: PersistOptions<T, unknown> = { partialize: (state) => state, version: 0, merge: mergeFields, ...given };
    let storage = "storage" in given ? given.storage : ofTheApp();
    if (storage === undefined) {
      return create((change: Change<T>, replace?: boolean): void => {
        console.warn(`[zustand persist middleware] Unable to update item '${options.name}', the given storage is currently unavailable.`);
        pass(set, change, replace);
      }, get, store);
    }
    let hydrated = false, turn = 0;
    const starting = new Set<(state: T) => void>(), finishing = new Set<(state: T) => void>();

    const keep = (): unknown => {
      const state = { ...get() };
      return storage?.setItem(options.name, { state: options.partialize === undefined ? state : options.partialize(state), version: options.version });
    };
    const setBefore = store.setState;
    store.setState = (change: Change<T>, replace?: boolean): unknown => { pass(setBefore, change, replace); return keep(); };
    const initial = create((change: Change<T>, replace?: boolean): unknown => { pass(set, change, replace); return keep(); }, get, store);
    store.getInitialState = (): T => initial;

    // Until `createStore` has the state, there is only the initial one.
    const now = (): T => get() ?? initial;
    let fromStorage: T | undefined;
    const choose = (kept: StorageValue<unknown> | null): Kept | Promise<Kept> => {
      if (kept === null) return { state: undefined, migrated: false };
      if (kept.version === undefined || kept.version === options.version) {
        if ((options.merge ?? mergeFields) === mergeFields) checkForm(options.name, kept.state, read);
        return { state: kept.state, migrated: false };
      }
      if (options.migrate !== undefined) return after(options.migrate(kept.state, kept.version), (state): Kept => ({ state, migrated: true }));
      console.error("State loaded from storage couldn't be migrated since no migrate function was provided");
      return { state: undefined, migrated: false };
    };
    const hydrate = (): Promise<void> | void => {
      if (storage === undefined) return;
      turn += 1;
      const mine = turn;
      hydrated = false;
      starting.forEach((listener) => listener(now()));
      const told = options.onRehydrateStorage?.(now());
      const use = (kept: Kept): unknown => {
        if (mine !== turn) return undefined;
        fromStorage = (options.merge ?? mergeFields)(kept.state, now());
        set(fromStorage, true);
        return kept.migrated ? keep() : undefined;
      };
      const finish = (): void => {
        if (mine !== turn) return;
        if (typeof told === "function") told(get(), undefined);
        const state = get();
        fromStorage = state;
        hydrated = true;
        finishing.forEach((listener) => listener(state));
      };
      const fail = (error: unknown): void => { if (mine === turn && typeof told === "function") told(undefined, error); };
      try {
        const done = after(after(after(storage.getItem(options.name), choose), use), finish);
        if (done instanceof Promise) return done.catch(fail);
      } catch (error) {
        try { fail(error); } catch { /* As the original: nobody hears an error of who hears the error. */ }
      }
    };

    const api: PersistApi<T, unknown, unknown> = {
      setOptions: (changed) => { options = { ...options, ...changed }; if (changed.storage !== undefined) storage = changed.storage; },
      clearStorage: () => { turn += 1; storage?.removeItem(options.name); },
      getOptions: () => options,
      rehydrate: () => hydrate(),
      hasHydrated: () => hydrated,
      onHydrate: (listener) => { starting.add(listener); return (): void => { starting.delete(listener); }; },
      onFinishHydration: (listener) => { finishing.add(listener); return (): void => { finishing.delete(listener); }; },
    };
    Object.assign(store, { persist: api });
    if (options.skipHydration !== true) hydrate();
    return fromStorage ?? initial;
  };
}
