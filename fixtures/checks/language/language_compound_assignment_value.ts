// A compound assignment as an expression is the variable's new value: (x += v)
// is x after the addition, also for strings, in a function and chained; a plain
// and a member assignment too (KNOWN_ISSUES §108). Compared with Node.
import { console } from "native:console";
let f = 4;
const r1 = (f += 2);
let g = 10;
const r2 = (g -= 3);
let h = 3;
const r3 = (h *= 5);
let m = 1;
const r4 = (m = 9);
let x = 0;
let y = 0;
x = y = 7;
const obj = { n: 1 };
const r5 = (obj.n += 10);
let s = "a";
const r6 = (s += "b");
function inside(): string {
  let k = 2;
  const q = (k += 3);
  return q + ":" + k;
}
console.log([r1, f, r2, g, r3, h, r4, m, x, y, r5, obj.n, r6, s, inside()].join(" "));
