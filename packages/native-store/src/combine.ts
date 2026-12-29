import type { StateCreator, StoreMutatorList } from "./index.ts";

type Write<T, U> = Omit<T, keyof U> & U;

/** A state made of its values, from which the type comes, and of what changes them. */
export function combine<T extends object, U extends object, Mps extends StoreMutatorList = [], Mcs extends StoreMutatorList = []>(
  initialState: T, create: StateCreator<T, Mps, Mcs, U>,
): StateCreator<Write<T, U>, Mps, Mcs>;
export function combine<T extends object, U extends object>(initialState: T, create: StateCreator<T & U, [], StoreMutatorList, U>): StateCreator<T & U, [], StoreMutatorList> {
  return (set, get, store) => ({ ...initialState, ...create(set, get, store) });
}
