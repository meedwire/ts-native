// The same program runs with zustand 5.0.15 (packages/native-store/src/original.test.ts): each line is the one it prints there.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
import { createStore } from "@meedwire/native-store";
import type { StateCreator, StoreApi } from "@meedwire/native-store";
import { combine, redux, subscribeWithSelector } from "@meedwire/native-store/middleware";
import { shallow } from "@meedwire/native-store/shallow";

interface Bears { bears: number; name: string; note?: string; food: string[]; add: (by: number) => void; reset: () => void }
const bears: StateCreator<Bears> = (set, get) => ({
  bears: 0, name: "a", food: ["honey"],
  add: (by) => set((state) => ({ bears: state.bears + by })),
  reset: () => set({ bears: 0, note: `had ${get().bears}` }),
});
const show = (s: Bears): string => `${s.bears} ${s.name} ${s.note ?? "-"} ${s.food.join("+")}`;

console.log("# partial, by function, methods stay");
const store = createStore<Bears>()(bears);
const stop = store.subscribe((state, previous) => console.log("told", show(previous), "->", show(state)));
store.getState().add(3);
store.getState().add(4);
store.getState().reset();
store.setState({ name: "b", note: undefined });
store.setState({});
store.setState((state) => state);
store.setState(store.getState());
store.setState({ bears: 2.5 });
console.log(Object.keys(store.getState()).join(","));
stop();
stop();
store.setState({ bears: 9 });
console.log(show(store.getState()), "|", show(store.getInitialState()), store.getInitialState() === store.getState());

console.log("# replace");
const whole = createStore<Bears>(bears), before = whole.getState();
whole.subscribe((state) => console.log("replaced", show(state)));
const other: Bears = { ...before, name: "other" };
whole.setState(other, true);
console.log(whole.getState() === other);
whole.setState((state) => ({ ...state, bears: 5 }), true);
whole.setState(before, true);
console.log(whole.getState() === before);

console.log("# what is not an object takes the place of the state");
const count = createStore<number>(() => 1);
count.subscribe((state, previous) => console.log("count", previous, state));
count.setState(2);
count.setState(2);
count.setState((n) => n + 0.5);
count.setState(NaN);
count.setState(NaN);
count.setState(0);
count.setState(-0);
count.setState(-0);
interface User { id: number; name: string }
const user = createStore<User | null>(() => null);
user.subscribe((state, previous) => console.log("user", previous?.name, state?.name));
user.setState({ id: 1, name: "ana" });
user.setState({ name: "bia" });
console.log(user.getState()?.id);
user.setState(null);
user.setState(null);
const list = createStore<string[]>(() => ["a"]);
list.setState(["b", "c"], true);
console.log(list.getState().join());
const table = createStore<Map<string, number>>(() => new Map<string, number>([["a", 1]]));
table.setState((state) => new Map<string, number>(state).set("b", 2), true);
console.log(table.getState().size, table.getState().get("b"));
const open = createStore<Record<string, number>>(() => ({}));
open.setState({ first: 1 });
open.setState({ second: 2 });
console.log(Object.entries(open.getState()).map(([key, value]) => `${key}=${value}`).join());

console.log("# order, and listeners that come and go while it tells");
const order = createStore<{ n: number }>(() => ({ n: 0 })), heard: string[] = [];
const late = (): void => { heard.push("late"); };
const third = (): void => { heard.push("third"); };
const second = (): void => { heard.push("second"); stopThird(); order.subscribe(late); };
order.subscribe(() => { heard.push("first"); });
order.subscribe(second);
const stopThird = order.subscribe(third);
order.setState({ n: 1 });
console.log(heard.join());
heard.length = 0;
order.setState({ n: 2 });
console.log(heard.join());
const again = createStore<{ n: number }>(() => ({ n: 0 }));
const twice = (state: { n: number }, previous: { n: number }): void => console.log("twice", previous.n, state.n);
again.subscribe((state) => { if (state.n === 1) again.setState({ n: 10 }); });
again.subscribe(twice);
again.subscribe(twice);
again.setState({ n: 1 });

console.log("# a listener that throws");
const loud = createStore<{ n: number }>(() => ({ n: 0 }));
loud.subscribe(() => { throw new Error("listener"); });
loud.subscribe(() => console.log("not told"));
try { loud.setState({ n: 1 }); } catch (error) { console.log(error instanceof Error ? error.message : "?", loud.getState().n); }

console.log("# the store inside of the initializer");
const inside = createStore<{ n: number; up: () => void; seen: number }>((set, get, api) => {
  api.subscribe((state) => console.log("inside", state.n));
  return { n: 1, up: () => api.setState({ n: get().n + 1 }), seen: 0 };
});
inside.getState().up();

console.log("# subscribeWithSelector");
const selected = createStore<Bears>()(subscribeWithSelector(bears));
selected.subscribe((state) => state.bears, (now, was) => console.log("bears", was, now), { fireImmediately: true });
selected.subscribe((state) => state.name, (now, was) => console.log("name", was, now));
selected.subscribe((state) => [state.bears > 1, state.name], (now, was) => console.log("pair", was.join(), now.join()), { equalityFn: shallow });
selected.subscribe((state) => state.bears, (now, was) => console.log("far", was, now), { equalityFn: (a, b) => Math.abs(a - b) < 3 });
const stopAll = selected.subscribe((state, previous) => console.log("all", show(previous), "->", show(state)));
selected.setState({ bears: 1 });
selected.setState({ name: "z" });
stopAll();
selected.setState({ bears: 2 });
selected.setState({ bears: NaN });
selected.setState({ bears: NaN });
selected.setState({ bears: 7 });

console.log("# combine and redux");
const both = createStore(combine({ n: 1, word: "w" }, (set, get) => ({ up: () => set((state) => ({ n: state.n + 1 })), text: () => `${get().word}${get().n}` })));
both.getState().up();
both.setState({ word: "x" });
console.log(both.getState().n, both.getState().text(), Object.keys(both.getState()).join());
type Action = { type: "add"; by: number } | { type: "clear" };
const reduced = createStore(redux((state: { n: number }, action: Action) => action.type === "add" ? { ...state, n: state.n + action.by } : { ...state, n: 0 }, { n: 1 }));
reduced.subscribe((state, previous) => console.log("reduced", previous.n, state.n));
console.log(reduced.dispatch({ type: "add", by: 4 }).type);
reduced.getState().dispatch({ type: "clear" });
const deep = createStore(subscribeWithSelector(combine({ n: 1 }, (set) => ({ up: () => set((state) => ({ n: state.n + 1 })) }))));
deep.subscribe((state) => state.n, (now, was) => console.log("deep", was, now));
deep.getState().up();

console.log("# shallow");
const one = { a: 1 }, same = (label: string, answer: boolean): void => console.log(label, answer);
same("numbers", shallow<number>(1, 1) && !shallow<number>(1, 2) && shallow(NaN, NaN) && !shallow(0, -0));
same("texts", shallow<string>("a", "a") && !shallow<string>("a", "b"));
same("null", shallow<{ a: number } | null>(null, one) || shallow<{ a: number } | undefined>(one, undefined));
same("objects", shallow({ a: 1, b: "x", c: one }, { a: 1, b: "x", c: one }));
same("other order", shallow<{ a: number; b: number }>({ a: 1, b: 2 }, { b: 2, a: 1 }));
same("inside differs", shallow({ a: one }, { a: { a: 1 } }));
same("one key more", shallow<{ a: number; b?: number }>({ a: 1 }, { a: 1, b: 2 }));
same("undefined is a key", shallow<{ a: number; b?: number }>({ a: 1, b: undefined }, { a: 1 }));
same("NaN inside", shallow({ a: NaN }, { a: NaN }));
same("lists", shallow([1, 2.5, 3], [1, 2.5, 3]));
same("lists of objects", shallow([one], [one]) && !shallow([one], [{ a: 1 }]));
same("shorter list", shallow([1, 2], [1]));
same("maps", shallow(new Map<string, number>([["a", 1], ["b", 2]]), new Map<string, number>([["b", 2], ["a", 1]])));
same("other value", shallow(new Map<string, number>([["a", 1]]), new Map<string, number>([["a", 2]])));
same("other key", shallow(new Map<string, number>([["a", 1]]), new Map<string, number>([["b", 1]])));
same("sets", shallow(new Set<number>([1, 2]), new Set<number>([2, 1])));
same("other set", shallow(new Set<number>([1, 2]), new Set<number>([1, 3])));
same("a list is not an object", shallow<number[] | Record<string, number>>([], {}));

const typed: StoreApi<Bears> = selected;
console.log(show(typed.getState()));
