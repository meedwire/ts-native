/** A store as a hook: a function that comes out of another one with what an object kept in a variable carries. */
export interface StoreApi<T> {
  getState(): T;
  getInitialState(): T;
  setState(change: (state: T) => T): void;
  subscribe(listener: (state: T, before: T) => void): () => void;
  persist: { name: string; clear(): void };
}
export interface UseStore<T> extends StoreApi<T> {
  (): T;
  <U>(select: (state: T) => U): U;
}

export function create<T>(): (first: T) => UseStore<T> {
  return (first) => {
    let state = first;
    let listeners: ((state: T, before: T) => void)[] = [];
    const api: StoreApi<T> = {
      getState: () => state,
      getInitialState: () => first,
      setState: (change) => {
        const before = state;
        state = change(state);
        for (const one of listeners) one(state, before);
      },
      subscribe: (listener) => {
        listeners = [...listeners, listener];
        return () => { listeners = listeners.filter((one) => one !== listener); };
      },
      persist: { name: "bears", clear: () => { state = first; } },
    };
    function useStore(): T;
    function useStore<U>(select: (state: T) => U): U;
    function useStore<U>(select?: (state: T) => U): T | U { return select === undefined ? api.getState() : select(api.getState()); }
    return Object.assign(useStore, api);
  };
}

export const useBears = create<{ bears: number; name: string }>()({ bears: 1, name: "one" });
