// A walk over a Map gives `[key, value]`, as in JavaScript: `for (const [key, value] of map)`, spread, `next()` and `entries()` (KNOWN_ISSUES §444).
import "native:string";
import { console } from "native:console";
import { Map } from "native:map"; import { Set } from "native:set";
const m = new Map<string, number[]>([["a", [1, 2]], ["b", []]]);
for (const [key, list] of m) console.log(key, list.length);
for (const entry of m) console.log(entry[0], entry[1].length, entry.length);
for (const [key, list] of m.entries()) { if (key === "a") m.delete("b"); console.log(key, list.length); }
const numbers = new Map<number, string>([[1, "um"], [2, "dois"]]);
console.log([...numbers].map(([n, word]) => `${n}:${word}`).join(), Array.from(numbers).length, [...numbers.entries()].map(([n]) => n * 2).join());
const copy = new Map<number, string>(numbers.entries()); console.log(copy.get(2) ?? "", copy.size);
const [first] = numbers; console.log(first?.[1] ?? "");
const step = numbers.entries().next(); if (!step.done) { const [n, word] = step.value; console.log(n, word); }
const again = new Map<number, string>([...numbers].filter(([n]) => n > 1)); console.log(again.size);
for (const [x, y] of new Set<string>(["q"]).entries()) console.log(x + y);
let key = "", total = 0; for ([key, [total = 0]] of m) console.log(key, total);
console.log(Object.fromEntries([...new Map<string, number>([["z", 1]])]).z ?? -1);
