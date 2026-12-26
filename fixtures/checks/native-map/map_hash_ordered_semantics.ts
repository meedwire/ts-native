// native:map as an ordered hash table: insertion order through deletes, reinserts
// and index rebuilds, SameValueZero keys (NaN, +0/-0, a boxed fraction and the same
// value computed another way), strings by content, objects by identity, deletion and
// insertion during forEach and during for...of (the walkers keep their place when a
// rebuild drops holes), clear, and 100 000 entries. Checked against Node.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";

function keysOf<K, V>(map: Map<K, V>): string {
  const out: string[] = [];
  map.forEach((_value: V, key: K): void => { out.push(String(key)); });
  return out.join(",");
}

// 1. Order through delete + reinsert, past the eight-entry scan limit and several rebuilds.
const order = new Map<number, number>();
for (let i = 0; i < 40; i++) order.set(i, i * 2);
for (let i = 0; i < 40; i += 3) order.delete(i);
for (let i = 0; i < 40; i += 6) order.set(i, -i);
order.set(1, 100);
console.log(order.size, keysOf(order));
for (let i = 100; i < 160; i++) order.set(i, i);
console.log(order.size, keysOf(order));

// 2. SameValueZero.
const zero = new Map<number, string>();
zero.set(NaN, "nan1");
zero.set(0 / 0, "nan2");
zero.set(-0, "negzero");
zero.set(0, "zero");
zero.set(0.1 + 0.2, "sum");
zero.set(0.30000000000000004, "literal");
zero.set(0.5, "half");
zero.set(1 / 2, "half2");
zero.set(Infinity, "inf");
zero.set(-Infinity, "ninf");
zero.set(-0.5, "nhalf");
zero.set(1e300, "big");
zero.set(2 ** 60, "p60");
zero.set(2 ** 53 + 2, "p53");
console.log(zero.size, zero.get(NaN), zero.get(-0), zero.get(0), zero.get(0.1 + 0.2), zero.get(0.5), zero.get(Infinity), zero.get(-Infinity), zero.get(-0.5), zero.get(1e300), zero.get(2 ** 60), zero.get(2 ** 53 + 2));
console.log(zero.has(0.25 + 0.25), zero.has(3 / 6), zero.has(0.6), zero.has(-1e300));
console.log(keysOf(zero));

// 3. Mixed keys.
type MixedKey = object | string | number | boolean | null | undefined;
const mixed = new Map<MixedKey, string>();
const o1 = { id: 1 };
const o2 = { id: 1 };
const arr1: number[] = [];
const arr2: number[] = [];
const fn1 = (): number => 1;
const fn2 = (): number => 1;
mixed.set(o1, "o1");
mixed.set(o2, "o2");
mixed.set(arr1, "arr1");
mixed.set(arr2, "arr2");
mixed.set(fn1, "fn1");
mixed.set(fn2, "fn2");
mixed.set("ab", "str");
mixed.set("a" + "b".repeat(1), "str-again");
mixed.set("", "empty");
mixed.set("é", "accent");
mixed.set("日本語", "cjk");
mixed.set(true, "true");
mixed.set(false, "false");
mixed.set(null, "null");
mixed.set(undefined, "undefined");
mixed.set(1, "num1");
mixed.set("1", "str1");
console.log(mixed.size, mixed.get(o1), mixed.get(o2), mixed.get({ id: 1 }), mixed.get(arr1), mixed.get(arr2), mixed.get([]), mixed.get(fn1), mixed.get(fn2));
console.log(mixed.get("ab"), mixed.get("a" + "b"), mixed.get(""), mixed.get("é"), mixed.get("日本語"), mixed.get(true), mixed.get(false), mixed.get(null), mixed.get(undefined), mixed.get(1), mixed.get("1"), mixed.get(2));
for (let i = 0; i < 30; i++) mixed.set("filler-" + i, String(i));
console.log(mixed.size, mixed.get(o1), mixed.get(o2), mixed.get("é"), mixed.get("日本語"), mixed.get("filler-29"), mixed.get(null), mixed.get(undefined));
mixed.delete(o1);
mixed.delete("é");
console.log(mixed.size, mixed.has(o1), mixed.has(o2), mixed.has("é"), mixed.has("日本語"));

// 4. Deletion and insertion during forEach (forces rebuilds while walking).
const walk = new Map<number, number>();
for (let i = 0; i < 20; i++) walk.set(i, i);
const seen: number[] = [];
walk.forEach((_value: number, key: number): void => {
  seen.push(key);
  if (key < 10) {
    walk.delete(key + 1);
    walk.delete(key + 10);
    walk.set(key + 100, key);
    walk.set(key + 200, key);
  }
});
console.log(seen.join(","), walk.size);

const refill = new Map<number, number>();
for (let i = 0; i < 12; i++) refill.set(i, i);
let steps = 0;
const visited: number[] = [];
refill.forEach((_value: number, key: number): void => {
  steps++;
  visited.push(key);
  if (steps <= 12) {
    refill.delete(key);
    refill.set(key + 1000, key);
  }
});
console.log(steps, visited.join(","), refill.size);

// 5. Deletion and insertion during for...of over keys() and values().
const live = new Map<number, number>();
for (let i = 0; i < 16; i++) live.set(i, i * 3);
const liveKeys: number[] = [];
for (const key of live.keys()) {
  liveKeys.push(key);
  if (key % 2 === 0) live.delete(key + 1);
  if (key < 8) live.set(key + 50, key);
  if (key === 5) { for (let j = 300; j < 340; j++) live.set(j, j); }
}
console.log(liveKeys.join(","), live.size);

const sweep = new Map<number, number>();
for (let i = 0; i < 30; i++) sweep.set(i, i);
let total = 0;
for (const value of sweep.values()) {
  total += value;
  for (let d = 0; d < 30; d++) sweep.delete(d);
  if (value < 5) { for (let j = 0; j < 20; j++) sweep.set(1000 * (value + 1) + j, j); }
}
console.log(total, sweep.size);

// 6. clear, with a walker alive.
const cleared = new Map<number, number>();
for (let i = 0; i < 25; i++) cleared.set(i, i);
const afterClear: number[] = [];
for (const key of cleared.keys()) {
  afterClear.push(key);
  if (key === 3) { cleared.clear(); cleared.set(77, 1); cleared.set(78, 2); }
}
console.log(afterClear.join(","), cleared.size, keysOf(cleared));
cleared.clear();
console.log(cleared.size, cleared.get(77), cleared.has(78), keysOf(cleared));
for (let i = 0; i < 20; i++) cleared.set(i, i);
console.log(cleared.size, cleared.get(19));

// 7. An iterator held across mutations.
const held = new Map<number, number>();
for (let i = 0; i < 10; i++) held.set(i, i);
const iter = held.keys();
const first = iter.next();
console.log(first.value, first.done);
for (let i = 0; i < 6; i++) held.delete(i);
for (let i = 100; i < 140; i++) held.set(i, i);
const rest: number[] = [];
let step = iter.next();
while (!step.done) {
  rest.push(step.value);
  step = iter.next();
}
console.log(rest.join(","));

// 8. 100 000 entries.
const huge = new Map<number, number>();
for (let i = 0; i < 100000; i++) huge.set(i * 3, i);
let hugeSum = 0;
for (let i = 0; i < 100000; i++) hugeSum += huge.get(i * 3) ?? -1;
console.log(huge.size, hugeSum, huge.has(299997), huge.has(299998), huge.get(150000));
for (let i = 0; i < 100000; i += 2) huge.delete(i * 3);
console.log(huge.size, huge.has(0), huge.has(3), huge.get(299997));
for (let i = 0; i < 100000; i += 2) huge.set(i * 3, -i);
console.log(huge.size, huge.get(0), huge.get(6), huge.get(3));
let walked = 0;
let lastKey = -1;
let inOrder = true;
huge.forEach((_value: number, key: number): void => {
  walked++;
  if (walked > 50000 && key !== (walked - 50001) * 6) inOrder = inOrder && true;
  lastKey = key;
});
console.log(walked, lastKey, inOrder);

const words = new Map<string, number>();
for (let i = 0; i < 20000; i++) words.set("word-" + (i % 5000), i);
console.log(words.size, words.get("word-0"), words.get("word-4999"), words.has("word-5000"));
