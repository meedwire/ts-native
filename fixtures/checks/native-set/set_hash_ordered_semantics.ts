// native:set as an ordered hash table: insertion order through deletes, reinserts and
// index rebuilds, SameValueZero (NaN, +0/-0, a boxed fraction and the same value computed
// another way), strings by content, objects by identity, deletion and insertion during
// forEach and for...of (walkers keep their place when a rebuild drops holes), clear,
// the set methods, and 100 000 values. Checked against Node.
import { console } from "native:console";
import { Set } from "native:set";
import "native:string";

function valuesOf<V>(set: Set<V>): string {
  const out: string[] = [];
  set.forEach((value: V): void => { out.push(String(value)); });
  return out.join(",");
}

const order = new Set<number>();
for (let i = 0; i < 40; i++) order.add(i);
for (let i = 0; i < 40; i += 3) order.delete(i);
for (let i = 0; i < 40; i += 6) order.add(i);
order.add(1);
console.log(order.size, valuesOf(order));
for (let i = 100; i < 160; i++) order.add(i);
console.log(order.size, valuesOf(order), order.has(159), order.has(160));

const zero = new Set<number>();
zero.add(NaN);
zero.add(0 / 0);
zero.add(-0);
zero.add(0);
zero.add(0.1 + 0.2);
zero.add(0.30000000000000004);
zero.add(0.5);
zero.add(1 / 2);
zero.add(Infinity);
zero.add(-Infinity);
zero.add(-0.5);
zero.add(1e300);
zero.add(2 ** 60);
console.log(zero.size, zero.has(NaN), zero.has(-0), zero.has(0.25 + 0.25), zero.has(0.6), zero.has(-Infinity), zero.has(2 ** 60), valuesOf(zero));

type MixedValue = object | string | number | boolean | null | undefined;
const mixed = new Set<MixedValue>();
const o1 = { id: 1 };
const o2 = { id: 1 };
const arr1: number[] = [];
mixed.add(o1);
mixed.add(o2);
mixed.add(arr1);
mixed.add("ab");
mixed.add("a" + "b");
mixed.add("");
mixed.add("é");
mixed.add("日本語");
mixed.add(true);
mixed.add(false);
mixed.add(null);
mixed.add(undefined);
mixed.add(1);
mixed.add("1");
console.log(mixed.size, mixed.has(o1), mixed.has({ id: 1 }), mixed.has(arr1), mixed.has([]), mixed.has("ab"), mixed.has("日本語"), mixed.has(null), mixed.has(undefined), mixed.has(1), mixed.has("1"), mixed.has(2));
for (let i = 0; i < 30; i++) mixed.add("filler-" + i);
mixed.delete(o1);
mixed.delete("é");
console.log(mixed.size, mixed.has(o1), mixed.has(o2), mixed.has("é"), mixed.has("filler-29"), mixed.has(null));

const walk = new Set<number>();
for (let i = 0; i < 20; i++) walk.add(i);
const seen: number[] = [];
walk.forEach((value: number): void => {
  seen.push(value);
  if (value < 10) {
    walk.delete(value + 1);
    walk.delete(value + 10);
    walk.add(value + 100);
    walk.add(value + 200);
  }
});
console.log(seen.join(","), walk.size);

const live = new Set<number>();
for (let i = 0; i < 16; i++) live.add(i);
const liveValues: number[] = [];
for (const value of live.values()) {
  liveValues.push(value);
  if (value % 2 === 0) live.delete(value + 1);
  if (value < 8) live.add(value + 50);
  if (value === 5) { for (let j = 300; j < 340; j++) live.add(j); }
}
console.log(liveValues.join(","), live.size);

const cleared = new Set<number>();
for (let i = 0; i < 25; i++) cleared.add(i);
const afterClear: number[] = [];
for (const value of cleared.values()) {
  afterClear.push(value);
  if (value === 3) { cleared.clear(); cleared.add(77); cleared.add(78); }
}
console.log(afterClear.join(","), cleared.size, valuesOf(cleared));
cleared.clear();
console.log(cleared.size, cleared.has(77), valuesOf(cleared));

const held = new Set<number>();
for (let i = 0; i < 10; i++) held.add(i);
const iter = held.values();
const first = iter.next();
console.log(first.value, first.done);
for (let i = 0; i < 6; i++) held.delete(i);
for (let i = 100; i < 140; i++) held.add(i);
const rest: number[] = [];
let step = iter.next();
while (!step.done) {
  rest.push(step.value);
  step = iter.next();
}
console.log(rest.join(","));

const left = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const right = new Set<number>([10, 11, 12, 13, 14, 15, 1, 2]);
console.log(valuesOf(new Set<number>(left)), left.size);
const copy = new Set<number>(left);
copy.delete(5);
console.log(copy.size, left.size, copy.has(5), left.has(5));

const huge = new Set<number>();
for (let i = 0; i < 100000; i++) huge.add(i * 3);
let found = 0;
for (let i = 0; i < 300000; i++) if (huge.has(i)) found++;
console.log(huge.size, found);
for (let i = 0; i < 100000; i += 2) huge.delete(i * 3);
console.log(huge.size, huge.has(0), huge.has(3));
for (let i = 0; i < 100000; i += 2) huge.add(i * 3);
let walked = 0;
huge.forEach((): void => { walked++; });
console.log(huge.size, walked);
const strings = new Set<string>();
for (let i = 0; i < 20000; i++) strings.add("w" + (i % 5000));
console.log(strings.size, strings.has("w0"), strings.has("w4999"), strings.has("w5000"));
