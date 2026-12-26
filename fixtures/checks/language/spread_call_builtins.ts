import { console } from "native:console";
import "native:string";

// Spread in a call: `Math.max/min(...xs)`, a user function of fixed arity and with a rest parameter,
// `xs.push(...ys)`, `new C(...args)`, `String.fromCharCode(...codes)`, `console.log(...xs)`. Compared with Node.

const arr: number[] = [3, 9, 4];
const none: number[] = [];

console.log("max", Math.max(...arr));
console.log("min", Math.min(...arr));
console.log("max-tail", Math.max(...arr, 1));
console.log("max-tail-big", Math.max(...arr, 50));
console.log("max-head", Math.max(1, ...arr));
console.log("max-literal", Math.max(...[3, 9, 4]));
console.log("max-empty", Math.max(...none));
console.log("min-empty", Math.min(...none));
console.log("max-two-spreads", Math.max(...arr, ...[20, 5]));

function sum3(a: number, b: number, c: number): number {
  return a * 100 + b * 10 + c;
}
function restSum(first: number, ...rest: number[]): string {
  let total = first;
  for (const item of rest) total += item;
  return first + ":" + rest.length + ":" + total;
}
const triple: [number, number, number] = [3, 9, 4];
const pair: [number, number] = [2, 3];
console.log("fixed", sum3(...triple));
console.log("fixed-mixed", sum3(1, ...pair));
console.log("rest", restSum(...triple));
console.log("rest-only-head", restSum(...[7]));

const target: number[] = [1];
const added = target.push(...arr);
console.log("push", added, target.join(","));
target.push(0, ...none);
console.log("push-empty", target.length);

class Point {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}
const coords: [number, number] = [5, 6];
const point = new Point(...coords);
console.log("new", point.x, point.y);

const codes: number[] = [72, 105, 33];
console.log("fromCharCode", String.fromCharCode(...codes));
console.log("log-spread", ...arr);
console.log("log-spread-mixed", "a", ...[1, 2], "z");
