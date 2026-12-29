// The same program runs with zustand 5.0.15 (packages/native-store/src/original.test.ts): each line is the one it prints there.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";
import { setTimeout } from "native:timers";
import { createStore } from "@meedwire/native-store";
import { combine, createJSONStorage, persist, subscribeWithSelector } from "@meedwire/native-store/middleware";
import type { PersistStorage, StateStorage, StorageValue } from "@meedwire/native-store/middleware";

const texts = new Map<string, string>();
const kept: StateStorage<void> = {
  getItem: (name) => { console.log("  read", name); return texts.get(name) ?? null; },
  setItem: (name, value) => { console.log("  write", name, value); texts.set(name, value); },
  removeItem: (name) => { console.log("  remove", name); texts.delete(name); },
};
const wait = (ms: number): Promise<void> => new Promise<void>((done) => { setTimeout(() => done(), ms); });
const slow: StateStorage<Promise<void>> = {
  getItem: async (name) => { await wait(2); return kept.getItem(name); },
  setItem: async (name, value) => { await wait(2); kept.setItem(name, value); },
  removeItem: async (name) => { await wait(2); kept.removeItem(name); },
};
const message = (error: unknown): string => error === undefined ? "no error" : error instanceof Error ? error.name : "not an error";

interface Bears { bears: number; name: string; food: string[]; note?: string; add: (by: number) => void }

console.log("# nothing kept yet");
const first = createStore<Bears>()(persist((set, get) => ({
  bears: 0, name: "a", food: ["honey"], add: (by) => set({ bears: get().bears + by }),
}), {
  name: "bears", storage: createJSONStorage(() => kept),
  onRehydrateStorage: (state) => { console.log("before", state.bears); return (after, error) => console.log("after", after?.bears, message(error)); },
}));
first.subscribe((state, previous) => console.log("told", previous.bears, state.bears));
console.log(first.persist.hasHydrated(), first.persist.getOptions().name, first.persist.getOptions().version);
first.getState().add(2);
first.setState({ name: "b" });
first.setState({ ...first.getState(), bears: 7 }, true);

console.log("# what was kept comes back, and the methods stay");
texts.set("again", `{"state":{"bears":41,"food":["fish","roots"],"note":"n"},"version":0}`);
const second = createStore<Bears>()(persist((set, get) => ({
  bears: 0, name: "a", food: [], add: (by) => set({ bears: get().bears + by }),
}), { name: "again", storage: createJSONStorage(() => kept) }));
second.getState().add(1);
console.log(second.getState().bears, second.getState().name, second.getState().food.join("+"), second.getState().note, second.getInitialState().bears);

console.log("# partialize");
const part = createStore<Bears>()(persist((set) => ({ bears: 1, name: "p", food: ["x"], add: (by) => set((state) => ({ bears: state.bears + by })) }), {
  name: "part", storage: createJSONStorage(() => kept), partialize: (state) => ({ bears: state.bears }),
}));
part.getState().add(1);
part.setState({ name: "q" });

console.log("# another version: migrate, now and later");
interface Count { count: number; label: string }
const old = `{"state":{"total":3},"version":1}`;
const upgrade = (state: unknown, version: number): Count => {
  console.log("migrate", version);
  const total: unknown = typeof state === "object" && state !== null && "total" in state ? state.total : 0;
  return { count: typeof total === "number" ? total * 10 : 0, label: "migrated" };
};
texts.set("old", old);
const migrated = createStore<Count>()(persist(() => ({ count: 0, label: "new" }), { name: "old", version: 2, storage: createJSONStorage(() => kept), migrate: upgrade }));
console.log(migrated.getState().count, migrated.getState().label, migrated.persist.hasHydrated());
texts.set("later", old);
const migratedLater = createStore<Count>()(persist(() => ({ count: 0, label: "new" }), {
  name: "later", version: 2, storage: createJSONStorage(() => kept), migrate: async (state, version) => { await wait(1); return upgrade(state, version); },
}));
console.log(migratedLater.getState().count, migratedLater.persist.hasHydrated());
await wait(20);
console.log(migratedLater.getState().count, migratedLater.persist.hasHydrated());
texts.set("without", old);
const without = createStore<Count>()(persist(() => ({ count: 5, label: "new" }), { name: "without", version: 2, storage: createJSONStorage(() => kept) }));
console.log(without.getState().count, without.persist.hasHydrated());
texts.set("throws", old);
const throws = createStore<Count>()(persist(() => ({ count: 6, label: "new" }), {
  name: "throws", version: 2, storage: createJSONStorage(() => kept), migrate: () => { throw new TypeError("no"); },
  onRehydrateStorage: () => (state, error) => console.log("after", state?.count, message(error)),
}));
console.log(throws.getState().count, throws.persist.hasHydrated());

console.log("# what cannot be read");
for (const [name, text] of [["broken", "{not json"], ["empty", ""], ["null", "null"], ["number", "3"], ["list", "[]"], ["no state", "{}"], ["state null", `{"state":null,"version":0}`]]) {
  if (name === undefined || text === undefined) continue;
  texts.set(name, text);
  const store = createStore<Count>()(persist(() => ({ count: 8, label: "first" }), {
    name, storage: createJSONStorage(() => kept), onRehydrateStorage: () => (state, error) => console.log("after", state?.count, message(error)),
  }));
  console.log(name, store.getState().count, store.getState().label, store.persist.hasHydrated());
}

console.log("# merge of its own");
texts.set("merge", `{"state":{"count":2},"version":0}`);
const merged = createStore<Count>()(persist(() => ({ count: 100, label: "sum" }), {
  name: "merge", storage: createJSONStorage(() => kept),
  merge: (saved, current) => {
    const count: unknown = typeof saved === "object" && saved !== null && "count" in saved ? saved.count : 0;
    return { ...current, count: current.count + (typeof count === "number" ? count : 0) };
  },
}));
console.log(merged.getState().count, merged.getState().label);

console.log("# by hand: skipHydration, listeners, options, clear");
texts.set("hand", `{"state":{"count":2,"label":"kept"},"version":0}`);
const hand = createStore<Count>()(persist(() => ({ count: 0, label: "new" }), { name: "hand", skipHydration: true, storage: createJSONStorage(() => kept) }));
const stopStart = hand.persist.onHydrate((state) => console.log("start", state.count));
const stopFinish = hand.persist.onFinishHydration((state) => console.log("finish", state.count));
console.log(hand.getState().count, hand.persist.hasHydrated());
await hand.persist.rehydrate();
console.log(hand.getState().count, hand.getState().label, hand.persist.hasHydrated());
stopStart();
stopFinish();
texts.set("other", `{"state":{"count":3},"version":0}`);
hand.persist.setOptions({ name: "other", partialize: (state) => ({ count: state.count, label: "" }) });
await hand.persist.rehydrate();
console.log(hand.getState().count, hand.getState().label, hand.persist.getOptions().name);
hand.setState({ count: 4 });
hand.persist.clearStorage();
console.log(texts.has("other"));

console.log("# a storage that answers later");
texts.set("slow", `{"state":{"count":9},"version":0}`);
const later = createStore<Count>()(persist(() => ({ count: 1, label: "first" }), {
  name: "slow", storage: createJSONStorage(() => slow), onRehydrateStorage: () => (state, error) => console.log("after", state?.count, message(error)),
}));
later.subscribe((state, previous) => console.log("told", previous.count, state.count));
console.log(later.getState().count, later.persist.hasHydrated());
later.persist.onFinishHydration((state) => console.log("finish", state.count));
await wait(20);
console.log(later.getState().count, later.persist.hasHydrated());
await later.setState({ count: 10 });
console.log("written", texts.get("slow"));
const race = later.persist.rehydrate();
later.persist.clearStorage();
await race;
await wait(20);
console.log(later.getState().count, later.persist.hasHydrated());
const refused = createStore<Count>()(persist(() => ({ count: 1, label: "first" }), {
  name: "refused", storage: createJSONStorage<Count>(() => ({ getItem: async () => { await wait(1); throw new RangeError("disk"); }, setItem: () => {}, removeItem: () => {} })),
  onRehydrateStorage: () => (state, error) => console.log("after", state?.count, message(error)),
}));
await wait(20);
console.log(refused.getState().count, refused.persist.hasHydrated());

console.log("# without a storage");
const nowhere = createStore<Count>()(persist(() => ({ count: 1, label: "first" }), { name: "nowhere", storage: createJSONStorage<Count>(() => { throw new Error("none"); }) }));
nowhere.setState({ count: 2 });
console.log(nowhere.getState().count);

console.log("# a storage of values, with other middlewares");
const values = new Map<string, StorageValue<Count>>();
const direct: PersistStorage<Count> = { getItem: (name) => values.get(name) ?? null, setItem: (name, value) => values.set(name, value), removeItem: (name) => values.delete(name) };
const stacked = createStore<Count>()(subscribeWithSelector(persist(() => ({ count: 1, label: "s" }), { name: "stack", storage: direct })));
stacked.subscribe((state) => state.count, (now, was) => console.log("count", was, now));
stacked.setState({ count: 2 });
stacked.setState({ label: "t" });
console.log(values.get("stack")?.state.count, values.get("stack")?.state.label, values.get("stack")?.version);
const inside = createStore<Count>()(persist(subscribeWithSelector(() => ({ count: 1, label: "s" })), { name: "inside", storage: direct }));
inside.subscribe((state) => state.label, (now, was) => console.log("label", was, now));
inside.setState({ label: "u" });
console.log(values.get("inside")?.state.label);
const both = createStore(persist(combine({ count: 1 }, (set) => ({ up: () => set((state) => ({ count: state.count + 1 })) })), { name: "both", storage: createJSONStorage(() => kept) }));
both.getState().up();
console.log(both.getState().count);
