// One line per call: name, tab, nanoseconds (the best of seven rounds). `[name]` is the older operation the new one leans on.
import { console } from "native:console";
import { performance } from "native:performance";
import "native:string";

let sink = 0;
function bench(name: string, count: number, body: (count: number) => number): void {
  let best = Infinity;
  for (let round = 0; round < 7; round++) {
    const start = performance.now();
    sink += body(count);
    const took = performance.now() - start;
    if (took < best) best = took;
  }
  console.log(`${name}\t${((best * 1e6) / count).toFixed(1)}`);
}

const words: string[] = ["um", "dois", "três", "quatro"];
bench("[=== número]", 5000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += ((i & 3) === 2 ? 1 : 0); }
  return sum;
});
bench("Object.is número", 5000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (Object.is(i & 3, 2) ? 1 : 0); }
  return sum;
});
bench("[=== texto]", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (words[i & 3]! === "dois" ? 1 : 0); }
  return sum;
});
bench("Object.is texto", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (Object.is(words[i & 3]!, "dois") ? 1 : 0); }
  return sum;
});
interface Point { x: number; y: number; z?: number }
const point: Point = { x: 1, y: 2 };
bench("[k in o]", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (((i & 1) === 0 ? "x" : "z") in point ? 1 : 0); }
  return sum;
});
bench("[Object.hasOwn]", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (Object.hasOwn(point, (i & 1) === 0 ? "x" : "z") ? 1 : 0); }
  return sum;
});
bench("hasOwnProperty", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (point.hasOwnProperty((i & 1) === 0 ? "x" : "z") ? 1 : 0); }
  return sum;
});
interface Row { id: number; kind: string }
const few: Row[] = [], many: Row[] = [];
for (let i = 0; i < 1000; i++) few.push({ id: i, kind: "k" + (i % 8) });
for (let i = 0; i < 4000; i++) many.push({ id: i, kind: "k" + (i % 500) });
bench("groupBy 1000 em 8", 300, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += Object.groupBy(few, (row) => row.kind)["k3"]!.length; }
  return sum;
});
bench("groupBy 4000 em 500", 60, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += Object.groupBy(many, (row) => row.kind)["k3"]!.length; }
  return sum;
});
bench("structuredClone pequeno", 50000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += structuredClone(point).x; }
  return sum;
});
bench("structuredClone 1000", 20, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += structuredClone(few).length; }
  return sum;
});
bench("[{} e uma chave]", 100000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { const made: Record<string, number> = {}; made["a"] = 1; sum += (made["a"] ?? 0); }
  return sum;
});
bench("create(null) e uma chave", 100000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { const made: Record<string, number> = Object.create(null); made["a"] = 1; sum += (made["a"] ?? 0); }
  return sum;
});
class Animal { name = "a"; speak(): number { return 1; } }
const pet = new Animal(), proto = Animal.prototype;
bench("[instanceof]", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (pet instanceof Animal ? 1 : 0); }
  return sum;
});
bench("getPrototypeOf classe", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (Object.getPrototypeOf(pet) === proto ? 1 : 0); }
  return sum;
});
bench("getPrototypeOf objeto", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (Object.getPrototypeOf(point) === Object.prototype ? 1 : 0); }
  return sum;
});
bench("defineProperty", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { const made: { x: number } = { x: 0 }; Object.defineProperty(made, "x", { value: i, writable: true, enumerable: true, configurable: true }); sum += made.x; }
  return sum;
});
console.log(sink === 0 ? "zero" : "ok");
