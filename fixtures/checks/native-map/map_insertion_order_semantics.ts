// native:map as JavaScript's Map: insertion order (a key set again after its
// delete goes to the end; the old runtime reused the freed slot), SameValueZero
// keys (one NaN key, -0 is +0), any number of entries, iteration that skips
// deleted entries and reaches entries set during the walk, and construction from
// a Map or an array of [key, value] pairs. Checked against Node.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";

function keysOf(map: Map<string, number>): string {
  const out: string[] = [];
  map.forEach((_value: number, key: string): void => { out.push(key); });
  return out.join(",");
}

const order = new Map<string, number>();
order.set("a", 1);
order.set("b", 2);
order.set("c", 3);
order.delete("a");
order.set("d", 4);
order.set("a", 5);
order.set("b", 20);
console.log(keysOf(order), order.size, order.get("b"), order.get("a"));

const numbers = new Map<number, string>();
numbers.set(NaN, "first");
numbers.set(NaN, "second");
numbers.set(-0, "zero");
console.log(numbers.size, numbers.get(NaN), numbers.get(0), numbers.has(-0));

const big = new Map<number, number>();
for (let i = 0; i < 100; i++) big.set(i % 41, i);
let total = 0;
big.forEach((value: number): void => { total += value; });
console.log(big.size, total, big.get(40), big.get(41));

const walk = new Map<string, number>([["x", 1], ["y", 2], ["z", 3]]);
const visited: string[] = [];
walk.forEach((_value: number, key: string): void => {
  visited.push(key);
  if (key === "x") { walk.delete("y"); walk.set("w", 4); }
});
console.log(visited.join(","), walk.size);

const copy = new Map<string, number>(walk);
copy.delete("x");
console.log(keysOf(copy), keysOf(walk));
walk.clear();
walk.set("again", 1);
console.log(keysOf(walk), walk.size);
