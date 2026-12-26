// A variable written in a loop only by `x++`, `--x` or `x += n` inside an `if`,
// or by an assignment inside an expression, is not folded to its value before
// the loop (O2 forgot those writes; KNOWN_ISSUES §108). Compared with Node.
import { console } from "native:console";

let a = 0;
for (let i = 0; i < 5; i++) a++;
let b = 0;
for (let i = 0; i < 5; i++) { if (i > 1) b++; }
let c = 0;
let previous = -1;
for (let i = 0; i < 5; i++) { const v = i * 2; if (v !== previous) c++; }
let d = 10;
for (let i = 0; i < 4; i++) --d;
let e = 0;
let f = 0;
for (let i = 0; i < 3; i++) e = (f += 2);
let g = 1;
for (let i = 0; i < 3; i++, g *= 2) {}
console.log([a, b, c, d, e, f, g, previous].join(" "));

function inFunction(limit: number): string {
  let count = 0;
  let total = 0;
  for (let i = 0; i < limit; i++) {
    if (i % 2 === 0) count++;
    total += i;
  }
  return count + " " + total;
}
console.log(inFunction(7));
