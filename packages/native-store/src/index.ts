// A store: a state, who changes it and who is told. The API is the one of zustand 5 (`zustand/vanilla`).
import { Set } from "native:set";
import { same } from "./same.ts";

/** What `setState` takes to change part of the state. */
export type Change<T> = T | Partial<T> | ((state: T) => T | Partial<T>);
/** What it takes to put another state in place of it. */
export type Whole<T> = T | ((state: T) => T);
export interface SetState<T> {
  (partial: Change<T>, replace?: false): void;
  (state: Whole<T>, replace: true): void;
}
export type Listener<T> = (state: T, previousState: T) => void;
export interface StoreApi<T> {
  setState: SetState<T>;
  getState: () => T;
  getInitialState: () => T;
  subscribe: (listener: Listener<T>) => () => void;
}
export type ExtractState<S> = S extends { getState: () => infer T } ? T : never;

/** What each middleware does to the type of the store; a middleware adds its own name with `declare module`. */
export interface StoreMutators<S, A> {}
export type StoreMutatorIdentifier = keyof StoreMutators<unknown, unknown>;
export type StoreMutatorList = [StoreMutatorIdentifier, unknown][];
export type Mutate<S, Ms> = number extends Ms["length" & keyof Ms] ? S
  : Ms extends [] ? S
  : Ms extends [[infer Name, infer Argument], ...infer Rest] ? Mutate<StoreMutators<S, Argument>[Name & StoreMutatorIdentifier], Rest>
  : never;
type Member<S, K> = K extends keyof S ? S[K] : never;
export type StateCreator<T, Mis extends StoreMutatorList = [], Mos extends StoreMutatorList = [], U = T> = ((
  setState: Member<Mutate<StoreApi<T>, Mis>, "setState">,
  getState: Member<Mutate<StoreApi<T>, Mis>, "getState">,
  store: Mutate<StoreApi<T>, Mis>,
) => U) & { $$storeMutators?: Mos };

function isUpdate<T>(change: Change<T>): change is (state: T) => T | Partial<T> { return typeof change === "function"; }
/** Whether it takes the place of the state: who passes `true` gave a whole one, by the type of `setState`; and what is not an object has no parts. */
function isWhole<T>(next: T | Partial<T>, replace: boolean | undefined): next is T { return replace ?? (typeof next !== "object" || next === null); }

function newStore<T>(create: StateCreator<T>): StoreApi<T> {
  const listeners = new Set<Listener<T>>();
  let state: T;
  const getState = (): T => state;
  // The state of now, and not the one of the change: a listener may have changed it again. Apart from `setState`, which then allocates nothing for it.
  const tell = (previous: T): void => listeners.forEach((listener) => listener(state, previous));
  const setState = (change: Change<T>, replace?: boolean): void => {
    const next = isUpdate(change) ? change(state) : change;
    if (same<T | Partial<T>>(next, state)) return;
    const previous = state;
    state = isWhole(next, replace) ? next : { ...previous, ...next };
    if (listeners.size > 0) tell(previous);
  };
  const store: StoreApi<T> = {
    setState, getState, getInitialState: (): T => initial,
    subscribe: (listener) => { listeners.add(listener); return (): void => { listeners.delete(listener); }; },
  };
  const initial = create(setState, getState, store);
  state = initial;
  return store;
}

export function createStore<T, Mos extends StoreMutatorList = []>(create: StateCreator<T, [], Mos>): Mutate<StoreApi<T>, Mos>;
export function createStore<T>(): <Mos extends StoreMutatorList = []>(create: StateCreator<T, [], Mos>) => Mutate<StoreApi<T>, Mos>;
export function createStore<T>(create?: StateCreator<T>): StoreApi<T> | ((create: StateCreator<T>) => StoreApi<T>) {
  return create === undefined ? (later: StateCreator<T>): StoreApi<T> => newStore(later) : newStore(create);
}
