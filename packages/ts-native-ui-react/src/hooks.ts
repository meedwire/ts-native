// The hooks of React. What each one keeps is a `Hook` of the component that calls it.
import { addHook, Hook, Instance, instanceNow, markMoved, nextHook, useEffectHook, type EffectCallback } from "./instance.ts";
import { sameDeps, sameValue, type DependencyList } from "./same.ts";

export type SetStateAction<S> = S | ((before: S) => S);
export type Dispatch<A> = (action: A) => void;
export interface RefObject<T> { current: T }

function isUpdater<S>(action: SetStateAction<S>): action is (before: S) => S { return typeof action === "function"; }
function isMaker<S>(first: S | (() => S)): first is () => S { return typeof first === "function"; }

// One for all: a function for each state costs some 250 bytes, and this one is there only until the real one is.
const nothing = (): void => {};
// VALUE: what it gives, when it was known before the body ran.
interface Update<S> { action: SetStateAction<S>; known: boolean; value: S }
// A state, and what was asked of it since the last run. Each class costs some 4 KB to who uses hooks: `useReducer` is the same one.
class StateHook<S, U, A> extends Hook {
  readonly name: string;
  value: S;
  updates: U[] | undefined = undefined;
  send: Dispatch<A> = nothing;
  constructor(name: string, first: S) { super(); this.name = name; this.value = first; }
  wait(update: U, instance: Instance): void {
    if (this.updates === undefined) this.updates = [];
    this.updates.push(update);
    instance.schedule();
  }
  // What the component sees from now on.
  give(value: S): void { if (!sameValue(value, this.value)) { this.value = value; markMoved(); } }
}
function after<S>(before: S, action: SetStateAction<S>): S { return isUpdater(action) ? action(before) : action; }

export function useState<S>(first: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
export function useState<S = undefined>(): [S | undefined, Dispatch<SetStateAction<S | undefined>>];
export function useState<S>(first?: S | (() => S)): [S | undefined, Dispatch<SetStateAction<S | undefined>>] {
  const old = nextHook("useState");
  if (old instanceof StateHook) {
    const updates = old.updates;
    if (updates !== undefined) {
      let value = old.value;
      old.updates = undefined;
      for (const update of updates) value = update.known ? update.value : after(value, update.action);
      old.give(value);
    }
    return [old.value, old.send];
  }
  const instance = instanceNow("useState"), hook = new StateHook<S | undefined, Update<S | undefined>, SetStateAction<S | undefined>>("useState", isMaker(first) ? first() : first);
  hook.send = (action): void => {
    if (instance.ended) return;
    // With nothing else to do, the same value does not run the component.
    const known = !instance.scheduled, value = known ? after(hook.value, action) : hook.value;
    if (!known || !sameValue(value, hook.value)) hook.wait({ action, known, value }, instance);
  };
  addHook(hook);
  return [hook.value, hook.send];
}

export type Reducer<S, A> = (state: S, action: A) => S;
export function useReducer<S, A>(reducer: Reducer<S, A>, first: S): [S, Dispatch<A>];
export function useReducer<S, A, I>(reducer: Reducer<S, A>, given: I, make: (given: I) => S): [S, Dispatch<A>];
export function useReducer<S, A>(reducer: Reducer<S, A>, given: S, make?: (given: S) => S): [S, Dispatch<A>] {
  const old = nextHook("useReducer");
  if (old instanceof StateHook) {
    const actions = old.updates;
    if (actions !== undefined) {
      let value = old.value;
      old.updates = undefined;
      for (const action of actions) value = reducer(value, action);
      old.give(value);
    }
    return [old.value, old.send];
  }
  const instance = instanceNow("useReducer"), hook = new StateHook<S, A, A>("useReducer", make === undefined ? given : make(given));
  hook.send = (action): void => { if (!instance.ended) hook.wait(action, instance); };
  addHook(hook);
  return [hook.value, hook.send];
}

// After the frame was shown, when one of DEPS changed; without them, every time the component runs.
export function useEffect(create: EffectCallback, deps?: DependencyList): void { useEffectHook("useEffect", false, create, deps); }
// Before the frame is drawn. What it changes is in the same frame.
export function useLayoutEffect(create: EffectCallback, deps?: DependencyList): void { useEffectHook("useLayoutEffect", true, create, deps); }

// What stays the same until DEPS change.
export class MemoHook<T> extends Hook {
  readonly name: string;
  value: T;
  deps: DependencyList | undefined;
  constructor(name: string, value: T, deps: DependencyList | undefined) { super(); this.name = name; this.value = value; this.deps = deps; }
}
export function useMemo<T>(make: () => T, deps: DependencyList | undefined): T {
  const old = nextHook("useMemo");
  if (old instanceof MemoHook) {
    if (!sameDeps(old.deps, deps)) { old.value = make(); old.deps = deps; }
    return old.value;
  }
  const hook = new MemoHook("useMemo", make(), deps);
  addHook(hook);
  return hook.value;
}
export function useCallback<T extends Function>(callback: T, deps: DependencyList): T {
  const old = nextHook("useCallback");
  if (old instanceof MemoHook) {
    if (!sameDeps(old.deps, deps)) { old.value = callback; old.deps = deps; }
    return old.value;
  }
  addHook(new MemoHook("useCallback", callback, deps));
  return callback;
}

export function useRef<T>(first: T): RefObject<T>;
export function useRef<T>(first: T | null): RefObject<T | null>;
export function useRef<T = undefined>(): RefObject<T | undefined>;
export function useRef<T>(first?: T): RefObject<T | undefined> {
  const old = nextHook("useRef");
  if (old instanceof MemoHook) return old.value;
  const hook = new MemoHook<RefObject<T | undefined>>("useRef", { current: first }, undefined);
  addHook(hook);
  return hook.value;
}
