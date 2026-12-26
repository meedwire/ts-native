// native:set as JavaScript's Set: any number of values (the old runtime kept
// eight and dropped the ninth add in silence), SameValueZero (NaN, -0),
// insertion order, iteration that skips deleted values and reaches values added
// during the walk, construction from a Set, an iterator, an array or a string,
// and the ES2025 methods. Checked against Node.
import { console } from "native:console";
import { Set } from "native:set";
import "native:string";

const big = new Set<number>();
for (let i = 0; i < 100; i++) big.add(i % 37);
let sum = 0;
for (const value of big) sum += value;
console.log(big.size, sum, big.has(36), big.has(37));

const special = new Set<number>([NaN, 0, -0, NaN, 1]);
console.log(special.size, special.has(NaN), special.has(-0), special.has(0));

const fromString = new Set<string>("hello world");
const letters: string[] = [];
for (const letter of fromString) letters.push(letter);
console.log(fromString.size, letters.join(""));

const order = new Set<string>(["b", "a", "c"]);
order.delete("a");
order.add("a");
const seen: string[] = [];
order.forEach((value: string): void => {
  seen.push(value);
  if (value === "b") order.add("d");
  if (value === "c") order.delete("a");
});
console.log(seen.join(","), order.size);

const walk = new Set<number>([1, 2, 3]);
const iterator = walk.values();
const first = iterator.next();
walk.clear();
walk.add(9);
const second = iterator.next();
console.log(first.value, second.done, second.value, walk.size);

const copy = new Set<number>(big);
copy.delete(0);
console.log(copy.size, big.size, new Set<number>(big.values()).size);

const a = new Set<number>([1, 2, 3, 4]);
const b = new Set<number>([3, 4, 5]);
const list = (set: Set<number>): string => {
  const out: number[] = [];
  for (const value of set) out.push(value);
  return out.join(",");
};
console.log(list(a.union(b)), list(a.intersection(b)), list(a.difference(b)), list(a.symmetricDifference(b)));
console.log(new Set<number>([3]).isSubsetOf(a), a.isSupersetOf(new Set<number>([1, 4])), a.isDisjointFrom(new Set<number>([7])), a.isDisjointFrom(b));

const objects = new Set<object>();
const shared = { id: 1 };
for (let i = 0; i < 20; i++) objects.add(i % 2 === 0 ? shared : { id: i });
console.log(objects.size, objects.has(shared), objects.has({ id: 1 }));
