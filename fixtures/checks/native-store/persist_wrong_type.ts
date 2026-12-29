// A field that was kept with another type (KNOWN_ISSUES §615): it is refused, the initial state stays, and `onRehydrateStorage` gets the error. A storage that
// reads the text into the type of what is kept does the same by itself.
import { console } from "native:console";
import { JSON } from "native:json";
import { createStore } from "@meedwire/native-store";
import { createJSONStorage, persist, type PersistStorage, type StateStorage } from "@meedwire/native-store/middleware";

interface Kept { count: number; name: string }
interface State extends Kept { rename(name: string): void }
let text: string | null = null;
const disk: StateStorage = { getItem: () => text, setItem: (_, value) => { text = value; }, removeItem: () => { text = null; } };
const read: PersistStorage<Kept> = {
  getItem: (key) => {
    const kept = disk.getItem(key);
    return typeof kept === "string" ? JSON.parse<{ state: Kept; version: number }>(kept) : null;
  },
  setItem: (key, value) => disk.setItem(key, JSON.stringify(value)),
  removeItem: (key) => disk.removeItem(key),
};
function open(storage: PersistStorage<Kept> | undefined): State {
  const store = createStore<State>()(persist<State, [], [], Kept>((set) => ({ count: 1, name: "a", rename: (name) => set({ name }) }), {
    name: "s", storage, partialize: (state) => ({ count: state.count, name: state.name }),
    onRehydrateStorage: () => (_, error) => { console.log(error === undefined ? "read" : "refused"); },
  }));
  return store.getState();
}
const typeName = (value: unknown): string => typeof value;

text = '{"state":{"count":7,"name":"b"},"version":0}';
const good = open(read);
console.log(good.count, good.name);
good.rename("c");
console.log(text);

text = '{"state":{"count":"seven","name":5},"version":0}';
const checked = open(read);
console.log(checked.count, checked.name === "a");

const plain = open(createJSONStorage(() => disk));
console.log(typeName(plain.count), typeName(plain.name));

// What is not a wrong type: a field that did not exist, one that the state no longer has, and the parts that a text does not prove.
interface Item { id: string; tags: readonly string[] }
type Shape = { kind: "dot"; at: number } | { kind: "text"; text: string };
interface Tree { name: string; children: Tree[] }
interface Rich {
  user: Item | null; items: Item[]; note?: string; on: boolean; by: Record<string, number>; shape: Shape; tree: Tree; mode: "light" | "dark"; only: { shape: Shape };
  toggle(): void;
}
const start: Omit<Rich, "toggle"> = {
  user: null, items: [], on: false, by: {}, shape: { kind: "dot", at: 1 }, tree: { name: "root", children: [] }, mode: "light", only: { shape: { kind: "dot", at: 2 } },
};
function rich(state: string): string {
  text = `{"state":${state},"version":0}`;
  const store = createStore<Rich>()(persist((set) => ({ ...start, toggle: () => set((now) => ({ on: !now.on })) }), {
    name: "rich", storage: createJSONStorage(() => disk), onRehydrateStorage: () => (_, error) => { console.log(error === undefined ? "read" : "refused"); },
  }));
  store.getState().toggle();
  const { user, items, note, on, by, shape, tree, mode } = store.getState();
  return `${user?.id ?? "nobody"} ${items.length} ${note ?? "-"} ${on} ${Object.keys(by).join("+")} ${shape.kind} ${tree.children.length} ${mode}`;
}
console.log(rich(`{"items":[{"id":"a","tags":["x"]}],"old":{"gone":1},"on":true}`));
console.log(rich(`{"user":{"id":"u","tags":[]},"note":"n","by":{"k":1},"shape":{"kind":"text","text":"t"},"tree":{"name":"t","children":[{"name":"u","children":[]}]},"mode":"dark"}`));
console.log(rich(`{"items":[{"id":"a"}]}`));
console.log(rich(`{"items":[{"id":"a","tags":[7]}]}`));
console.log(rich(`{"user":[]}`));
console.log(rich(`{"tree":{"name":"t","children":[{"name":5,"children":[]}]}}`));
console.log(rich(`{"by":{"k":"one"}}`));
