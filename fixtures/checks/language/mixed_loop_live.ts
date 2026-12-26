// `for...of` over a value of more than one kind (`Set<T> | T[]`) sees what the loop adds and removes, as over a value of one kind.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";

function grow(items: Set<number> | number[]): string {
  let seen = "";
  for (const item of items) {
    seen += `${item} `;
    if (item < 5) { if (Array.isArray(items)) items.push(item + 3); else items.add(item + 3); }
  }
  return seen;
}

function shrink(items: Set<string> | string[]): string {
  let seen = "";
  for (const item of items) {
    seen += item;
    if (item === "a") { if (Array.isArray(items)) items.pop(); else items.delete("b"); }
  }
  return seen;
}

function walk(items: Set<number> | ReturnType<Set<number>["values"]> | number[], stop: number): number {
  let sum = 0;
  outer: for (const item of items) {
    for (const other of [1, 2]) { if (other === 2) continue outer; if (item === stop) break outer; sum += item * other; }
  }
  return sum;
}

console.log(grow(new Set<number>([1, 2])), grow([1, 2]), grow(new Set<number>()), grow([]));
console.log(shrink(new Set<string>(["a", "b", "c"])), shrink(["a", "b", "c"]));

const values = new Set<number>([1, 2, 3, 4]), left = values.values();
console.log(walk(values, 9), walk([5, 6, 7], 7), walk(left, 3), walk(left, 9));

const found: (() => number)[] = [];
const source: Map<string, number> | Set<number> = values.size > 3 ? values : new Map<string, number>([["k", 1]]);
if (source instanceof Set) for (const item of source) found.push(() => item);
console.log(found.map((one) => one()).join());

function each(items: Set<number> | number[]): number[] {
  const out: number[] = [];
  let last = -1;
  for (last of items) out.push(last);
  for (const [at, item] of [...items].entries()) out.push(at * item);
  return [...out, last];
}
console.log(each(new Set<number>([3, 4])).join(), each([3, 4]).join());

async function later(items: Set<number> | number[]): Promise<string> {
  let seen = "";
  for (const item of items) {
    await Promise.resolve();
    seen += `${item};`;
    if (item === 1) { if (Array.isArray(items)) items.push(8); else items.add(8); }
  }
  return seen;
}
void later(new Set<number>([1, 2])).then((one) => later([1, 2]).then((two) => console.log(one, two)));

// A typed array: what the loop writes ahead of itself is read, and it takes no copy.
const bytes = new Uint8Array([1, 2, 3]), halves = new Float64Array([0.5, 1.5]);
let read = "";
for (const byte of bytes) { read += `${byte} `; if (byte === 1) bytes[2] = 9; }
for (const half of halves) { read += `${half} `; halves[1] = 2.25; }
function total(items: Uint8Array | Float64Array | number[]): number { let sum = 0; for (const item of items) sum += item; return sum; }
console.log(read, total(bytes), total(halves), total([1, 2]));

// Text or a list: in a loop, a spread and both patterns, text is walked by code point.
function parts(value: string | string[]): string {
  let seen = "";
  for (const part of value) seen += `${part}|`;
  const [first, second] = value;
  let a = "", b = "";
  [a, b] = value;
  return `${seen} ${[...value].join("/")} ${first},${second} ${a},${b}`;
}
console.log(parts("a🙂b"), parts(["x", "yz"]));
let p = "", q = "";
[p, q] = "🙂z";
console.log(p, q);
