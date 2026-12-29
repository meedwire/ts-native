import type { StateCreator, StoreMutatorList } from "./index.ts";

type Write<T, U> = Omit<T, keyof U> & U;
interface Dispatch<A> { dispatch: (action: A) => A }

declare module "./index.ts" {
  interface StoreMutators<S, A> { "zustand/redux": Write<S, Dispatch<A>> }
}

/** The state changes only by actions, given to a reducer. */
export function redux<T, A extends { type: string }, Cms extends StoreMutatorList = []>(
  reducer: (state: T, action: A) => T, initialState: T,
): StateCreator<Write<T, Dispatch<A>>, Cms, [["zustand/redux", A]]>;
export function redux<T, A>(reducer: (state: T & Dispatch<A>, action: A) => T & Dispatch<A>, initialState: T): StateCreator<T & Dispatch<A>, [], StoreMutatorList> {
  return (set, _get, store) => {
    const dispatch = (action: A): A => { set((state) => reducer(state, action), false); return action; };
    Object.assign(store, { dispatch });
    return { dispatch, ...initialState };
  };
}
