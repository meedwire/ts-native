// Metamorphic check of the ordered hash table of native:map and native:set: a long run of
// pseudo-random operations (fixed seed) on the Map/Set and on a naive model (an array of
// pairs, linear search, SameValueZero by hand) must agree after every operation on the
// result, the size and, every 50 operations, on the full iteration order. Checked against Node.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";

type Key = number | string | object;
type Pair = { key: Key; value: number };

const pool: Key[] = [];
for (let i = 0; i < 70; i++) pool.push(i);
for (let i = 0; i < 12; i++) pool.push(i + 0.5);
for (let i = 0; i < 40; i++) pool.push("k" + i);
pool.push(NaN, -0, 0, Infinity, -Infinity, 1e21, "", "日本", 2 ** 60);
for (let i = 0; i < 20; i++) pool.push({ id: i });

function same(a: Key, b: Key): boolean {
  return a === b || (a !== a && b !== b);
}

function find(model: Pair[], key: Key): number {
  for (let i = 0; i < model.length; i++) if (same(model[i]!.key, key)) return i;
  return -1;
}

let seed = 123456789;
function next(limit: number): number {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor(seed / 65536) % limit;
}

function render(key: Key): string {
  return typeof key === "object" ? ("id" in key ? "obj" + String(key.id) : "object") : typeof key + ":" + String(key);
}

function run(rounds: number, keysInPlay: number): void {
  const map = new Map<Key, number>();
  const set = new Set<Key>();
  const model: Pair[] = [];
  let mismatches = 0;
  let deletes = 0;
  let checks = 0;
  for (let step = 0; step < rounds; step++) {
    const key = pool[next(keysInPlay)]!;
    const op = next(100);
    if (op < 45) {
      map.set(key, step);
      set.add(key);
      const at = find(model, key);
      if (at >= 0) model[at]!.value = step;
      else model.push({ key: typeof key === "number" ? key + 0 : key, value: step });
    } else if (op < 75) {
      const at = find(model, key);
      if (map.get(key) !== (at >= 0 ? model[at]!.value : undefined)) mismatches++;
      if (map.has(key) !== (at >= 0) || set.has(key) !== (at >= 0)) mismatches++;
    } else if (op < 98) {
      const at = find(model, key);
      const removed = map.delete(key);
      const removedFromSet = set.delete(key);
      if (removed !== (at >= 0) || removedFromSet !== (at >= 0)) mismatches++;
      if (at >= 0) { model.splice(at, 1); deletes++; }
    } else {
      map.clear();
      set.clear();
      model.length = 0;
    }
    if (map.size !== model.length || set.size !== model.length) mismatches++;
    if (step % 50 === 0) {
      checks++;
      const mapOrder: string[] = [];
      map.forEach((value: number, k: Key): void => { mapOrder.push(render(k) + "=" + value); });
      const setOrder: string[] = [];
      for (const k of set.values()) setOrder.push(render(k));
      const expectedMap = model.map((pair: Pair): string => render(pair.key) + "=" + pair.value).join("|");
      const expectedSet = model.map((pair: Pair): string => render(pair.key)).join("|");
      if (mapOrder.join("|") !== expectedMap || setOrder.join("|") !== expectedSet) mismatches++;
    }
  }
  console.log("rounds", rounds, "keys", keysInPlay, "mismatches", mismatches, "deletes", deletes, "checks", checks, "final", model.length);
}

run(3000, 20);
run(6000, 60);
run(8000, 100);
run(8000, pool.length);
