import { console } from "native:console";
import { Map } from "native:map";
import named, { evens, two } from "./generator_module/numbers.ts";

// A generator without a written type, of another module, and where the type says less than a generator.
function* count(to: number) { for (let at = 0; at < to; at++) yield at; }
let sum = 0;
for (const x of count(5)) sum += x * 1.5;
console.log(sum);
const all = [...count(3)].map((one) => one + 0.5);
console.log(all.length, all[2]);
for (const x of named()) console.log(x);
for (const x of two()) console.log(x);
for (const x of evens(4)) console.log(x);
interface Bag { [Symbol.iterator](): Iterator<number> }
const bag: Bag = { [Symbol.iterator]: () => count(2) };
for (const x of bag) console.log(x);
const either: number[] | Generator<number> = sum > 1 ? count(2) : [9];
for (const x of either) console.log(x);
const held = new Map<string, Generator<number>>([["a", count(2)]]);
for (const x of held.get("a") ?? []) console.log(x);
const iterable: Iterable<number> = count(2);
for (const x of iterable) console.log(x);
const it: Iterator<number> = count(1);
console.log(it.next().value, it.next().done);
console.log(typeof count, typeof count(1));
