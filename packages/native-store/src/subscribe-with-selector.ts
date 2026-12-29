import type { Listener, StateCreator, StoreMutatorList } from "./index.ts";
import { same } from "./same.ts";

type Write<T, U> = Omit<T, keyof U> & U;
interface SelectorOptions<U> { equalityFn?: (a: U, b: U) => boolean; fireImmediately?: boolean }
interface SelectorSubscribe<T> {
  subscribe: {
    (listener: Listener<T>): () => void;
    <U>(selector: (state: T) => U, listener: Listener<U>, options?: SelectorOptions<U>): () => void;
  };
}

declare module "./index.ts" {
  interface StoreMutators<S, A> {
    "zustand/subscribeWithSelector": S extends { getState: () => infer T } ? Write<S, SelectorSubscribe<T>> : never;
  }
}

/** `subscribe` also takes a part of the state, and tells only when that part changes. */
export function subscribeWithSelector<T, Mps extends StoreMutatorList = [], Mcs extends StoreMutatorList = []>(
  create: StateCreator<T, [...Mps, ["zustand/subscribeWithSelector", never]], Mcs>,
): StateCreator<T, Mps, [["zustand/subscribeWithSelector", never], ...Mcs]>;
export function subscribeWithSelector<T>(create: StateCreator<T, [], StoreMutatorList>): StateCreator<T, [], StoreMutatorList> {
  return (set, get, store) => {
    const subscribe = store.subscribe;
    function select(listener: Listener<T>): () => void;
    function select<U>(selector: (state: T) => U, listener: Listener<U>, options?: SelectorOptions<U>): () => void;
    function select<U>(...given: [listener: Listener<T>] | [selector: (state: T) => U, listener: Listener<U>, options?: SelectorOptions<U>]): () => void {
      if (given.length === 1) return subscribe(given[0]);
      const [selector, listener, options] = given;
      const equal = options?.equalityFn ?? same;
      let current = selector(store.getState());
      if (options?.fireImmediately === true) listener(current, current);
      return subscribe((state) => {
        const next = selector(state);
        if (equal(current, next)) return;
        const previous = current;
        current = next;
        listener(next, previous);
      });
    }
    store.subscribe = select;
    return create(set, get, store);
  };
}
