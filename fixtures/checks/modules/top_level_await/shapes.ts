// What a module that waits may have at its top: classes, blocks, loops, closures, patterns, and names of modules that wait too.
import { console } from "native:console";
import * as mid from "./mid.ts";
import { Dog, Color, left, middle, bump } from "./mid.ts";
import Main, { counter } from "./base.ts";
console.log(new Dog("rex").say(), new mid.Animal("a").say(), mid.Animal.count, new Dog("b") instanceof mid.Animal);
console.log(Color.Blue, Color[1], left, middle, bump(), bump(), counter, new Main().value);
const made: Array<() => number> = [];
{
  let inner = 1;
  made.push(() => inner);
  await null;
  inner += 5;
  for (const at of [1, 2, 3]) { await null; made.push(() => at + inner); }
}
console.log(made.map((one) => one()).join());
let total = 0;
const add = (n: number): void => { total += n; };
for (let i = 0; i < 1000; i++) add(i);
console.log(total);
label: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j === 1) continue label; if (i === 2) break label; console.log(i, j, await Promise.resolve(i + j)); } }
switch (await Promise.resolve("k")) { case "k": { const k = await Promise.resolve("switch"); console.log(k); break; } default: console.log("no"); }
const shape = { a: await Promise.resolve(1), b: [await Promise.resolve(2)] };
console.log(shape.a + shape.b[0]!, (await Promise.resolve(shape)).b.length, true && await Promise.resolve("and"), false ? await Promise.resolve(1) : "else");
class Kept { static readonly all: string[] = []; static { Kept.all.push(left); } }
console.log(Kept.all.join());
var old = await Promise.resolve("var"); console.log(old);
const Named = class { v = 7; }; console.log(new Named().v);
try { await Promise.reject(new Error("no")); } catch { console.log("caught"); }
export const shapes = "shapes";
