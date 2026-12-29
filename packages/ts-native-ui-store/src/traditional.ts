// The hooks of a store with who says what is the same given to them (`zustand/traditional`).
import { createStore, type ExtractState, type Mutate, type StateCreator, type StoreApi, type StoreMutatorList } from "@meedwire/native-store";
import { same as isSame } from "@meedwire/native-store/same";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ReadonlyStoreApi } from "./react.ts";

export type Same<U> = (a: U, b: U) => boolean;
export type UseBoundStoreWithEqualityFn<S extends ReadonlyStoreApi<unknown>> = {
  (): ExtractState<S>;
  <U>(selector: (state: ExtractState<S>) => U, equalityFn?: Same<U>): U;
} & S;

interface Chosen<T, U> { state: T; value: U }
interface Shown<U> { value: U }

function useChosen<T, U>(api: ReadonlyStoreApi<T>, selector: (state: T) => U, same: Same<U> | undefined): U {
  const shown = useRef<Shown<U>>();
  const read = useMemo(() => {
    let last: Chosen<T, U> | undefined;
    return (): U => {
      const state = api.getState();
      if (last !== undefined && isSame(last.state, state)) return last.value;
      const next = selector(state), before = last ?? shown.current;
      last = { state, value: before !== undefined && same !== undefined && same(before.value, next) ? before.value : next };
      return last.value;
    };
  }, [api, selector, same]);
  const value = useSyncExternalStore(api.subscribe, read);
  useEffect(() => { shown.current = { value }; }, [value]);
  return value;
}

export function useStoreWithEqualityFn<S extends ReadonlyStoreApi<unknown>>(api: S): ExtractState<S>;
export function useStoreWithEqualityFn<S extends ReadonlyStoreApi<unknown>, U>(api: S, selector: (state: ExtractState<S>) => U, equalityFn?: Same<U>): U;
export function useStoreWithEqualityFn<T, U>(api: ReadonlyStoreApi<T>, selector?: (state: T) => U, equalityFn?: Same<U>): T | U {
  return selector === undefined ? useChosen(api, whole, undefined) : useChosen(api, selector, equalityFn);
}
function whole<T>(state: T): T { return state; }

/** For any type: the one of a store is of each thing that is chosen from it. */
type SameOfAny = <U>(a: U, b: U) => boolean;
function bound<T>(api: StoreApi<T>, usual: SameOfAny | undefined): UseBoundStoreWithEqualityFn<StoreApi<T>> {
  function useBoundStore(): T;
  function useBoundStore<U>(selector: (state: T) => U, equalityFn?: Same<U>): U;
  function useBoundStore<U>(selector?: (state: T) => U, equalityFn?: Same<U>): T | U {
    return selector === undefined ? useChosen(api, whole, usual) : useChosen(api, selector, equalityFn ?? usual);
  }
  return Object.assign(useBoundStore, api);
}

export function createWithEqualityFn<T, Mos extends StoreMutatorList = []>(make: StateCreator<T, [], Mos>, defaultEqualityFn?: SameOfAny): UseBoundStoreWithEqualityFn<Mutate<StoreApi<T>, Mos>>;
export function createWithEqualityFn<T>(): <Mos extends StoreMutatorList = []>(make: StateCreator<T, [], Mos>, defaultEqualityFn?: SameOfAny) => UseBoundStoreWithEqualityFn<Mutate<StoreApi<T>, Mos>>;
export function createWithEqualityFn<T>(make?: StateCreator<T>, defaultEqualityFn?: SameOfAny): UseBoundStoreWithEqualityFn<StoreApi<T>> | ((make: StateCreator<T>, defaultEqualityFn?: SameOfAny) => UseBoundStoreWithEqualityFn<StoreApi<T>>) {
  if (make !== undefined) return bound<T>(createStore<T>()(make), defaultEqualityFn);
  return (later: StateCreator<T>, usual?: SameOfAny) => bound<T>(createStore<T>()(later), usual);
}
