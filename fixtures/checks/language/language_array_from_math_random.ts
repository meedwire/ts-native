// Array.from (an array, a string, an array-like `{ length }`, with a map
// function) and Array.of; Math.random gives numbers in [0, 1) that vary.
// Compared with Node (the random values are checked by their properties).
import { console } from "native:console";
import "native:string";

console.log(Array.from([1, 2, 3]).join(",") + " | " + Array.from([1, 2, 3], (value: number, index: number): number => value * 10 + index).join(","));
console.log(Array.from("abc").join("-") + " | " + Array.from({ length: 4 }, (_value: unknown, index: number): string => "X-" + index).join(":"));
console.log(Array.of(7, 8, 9).join(",") + " | " + Array.from({ length: 0 }).length + " | " + Array.of().length);
const copy = Array.from([4, 5]);
copy.push(6);
console.log(copy.join(","));

let inRange = true;
let distinct = 0;
let previous = -1;
for (let index = 0; index < 1000; index++) {
  const value = Math.random();
  if (!(value >= 0 && value < 1)) inRange = false;
  if (value !== previous) distinct++;
  previous = value;
}
console.log("random " + typeof Math.random() + " inRange=" + inRange + " distinct>990=" + (distinct > 990) + " " + (((Math.random() * 100) | 0) < 100));
