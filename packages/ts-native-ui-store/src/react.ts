// A store read by components: each one runs again only when what it chose of the state changes.
import { createStore, type ExtractState, type Mutate, type StateCreator, type StoreApi, type StoreMutatorList } from "@meedwire/native-store";
import { useCallback, useSyncExternalStore } from "react";

export type ReadonlyStoreApi<T> = Pick<StoreApi<T>, "getState" | "getInitialState" | "subscribe">;
/** The hook of one store, with the store in it: `useBears((state) => state.bears)` and `useBears.getState()`. */
export type UseBoundStore<S extends ReadonlyStoreApi<unknown>> = {
  (): ExtractState<S>;
  <U>(selector: (state: ExtractState<S>) => U): U;
} & S;

/** What SELECTOR gives has to be the same (`Object.is`) while the state is; for a new object at each call there is `useShallow`. */
export function useStore<S extends ReadonlyStoreApi<unknown>>(api: S): ExtractState<S>;
export function useStore<S extends ReadonlyStoreApi<unknown>, U>(api: S, selector: (state: ExtractState<S>) => U): U;
export function useStore<T, U>(api: ReadonlyStoreApi<T>, selector?: (state: T) => U): T | U {
  const read = useCallback((): T | U => selector === undefined ? api.getState() : selector(api.getState()), [api, selector]);
  return useSyncExternalStore(api.subscribe, read);
}

function bound<T>(api: StoreApi<T>): UseBoundStore<StoreApi<T>> {
  function useBoundStore(): T;
  function useBoundStore<U>(selector: (state: T) => U): U;
  function useBoundStore<U>(selector?: (state: T) => U): T | U { return selector === undefined ? useStore(api) : useStore(api, selector); }
  return Object.assign(useBoundStore, api);
}

export function create<T, Mos extends StoreMutatorList = []>(make: StateCreator<T, [], Mos>): UseBoundStore<Mutate<StoreApi<T>, Mos>>;
export function create<T>(): <Mos extends StoreMutatorList = []>(make: StateCreator<T, [], Mos>) => UseBoundStore<Mutate<StoreApi<T>, Mos>>;
export function create<T>(make?: StateCreator<T>): UseBoundStore<StoreApi<T>> | ((make: StateCreator<T>) => UseBoundStore<StoreApi<T>>) {
  return make === undefined ? (later: StateCreator<T>) => bound<T>(createStore<T>()(later)) : bound<T>(createStore<T>()(make));
}
