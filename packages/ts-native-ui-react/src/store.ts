// What an app keeps outside of the components.
import { MemoHook } from "./hooks.ts";
import { addHook, Hook, instanceNow, markMoved, nextHook, useEffectHook, type Instance } from "./instance.ts";
import { sameValue } from "./same.ts";

class StoreHook<T> extends Hook {
  readonly name = "useSyncExternalStore";
  value: T;
  read: () => T;
  readonly check: () => void;
  constructor(instance: Instance, read: () => T, value: T) {
    super();
    this.read = read;
    this.value = value;
    this.check = () => { if (!sameValue(this.value, this.read())) instance.schedule(); };
  }
}
export function useSyncExternalStore<T>(subscribe: (changed: () => void) => () => void, getSnapshot: () => T, _getServerSnapshot?: () => T): T {
  const old = nextHook("useSyncExternalStore"), value = getSnapshot();
  let hook: StoreHook<T>;
  if (old instanceof StoreHook) {
    hook = old;
    hook.read = getSnapshot;
    if (!sameValue(hook.value, value)) { hook.value = value; markMoved(); }
  } else {
    hook = new StoreHook(instanceNow("useSyncExternalStore"), getSnapshot, value);
    addHook(hook);
  }
  const check = hook.check;
  // It may have changed between the run of the body and here, and until it is heard.
  useEffectHook("useSyncExternalStore: read", true, check, [value, getSnapshot]);
  useEffectHook("useSyncExternalStore: subscribe", false, () => { check(); return subscribe(check); }, [subscribe]);
  return value;
}

let ids = 0;
// A text that no other call has, and the same while the component is on the page.
export function useId(): string {
  const old = nextHook("useId");
  if (old instanceof MemoHook) return old.value;
  ids += 1;
  const hook = new MemoHook("useId", `_r_${ids}_`, undefined);
  addHook(hook);
  return hook.value;
}
