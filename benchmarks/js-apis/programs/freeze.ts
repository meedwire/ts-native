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

const field: { x: number } = { x: 0 }, list: number[] = [0, 1, 2, 3];
bench("[objeto novo]", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { const made: { x: number; y: number } = { x: i, y: 2 }; sum += made.x; }
  return sum;
});
bench("freeze objeto novo", 1000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += Object.freeze({ x: i, y: 2 }).x; }
  return sum;
});
bench("escrita em campo", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { field.x = i; sum += field.x; }
  return sum;
});
bench("escrita em lista", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { list[i & 3] = i; sum += list[i & 3]!; }
  return sum;
});
console.log(sink === 0 ? "zero" : "ok");
