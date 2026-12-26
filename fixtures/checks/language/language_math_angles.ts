// Math.sin/cos/tan/asin/acos/atan/atan2/cbrt/hypot/imul/clz32 against Node: the special values as they are written, the rest
// to 14 digits (a last digit may differ, see features/globals/runtime/math.ts).
import { console } from "native:console";

function id(value: number): number {
  return value;
}
function short(value: number): string {
  return value === 0 ? (1 / value < 0 ? "-0" : "0") : value.toPrecision(14);
}

const angles = [0, -0, 1e-9, 0.1, 0.5, Math.PI / 4, 0.7, 1, Math.PI / 2, 2, Math.PI, -3, 4, 5, 6, 2 * Math.PI, 10, -100, 1000.5, 1e6, NaN, Infinity];
for (const x of angles) console.log("angle " + x + " " + short(Math.sin(x)) + " " + short(Math.cos(x)) + " " + (Math.abs(Math.cos(x)) < 1e-9 ? "far" : short(Math.tan(x))));
for (const x of [0, -0, 1e-9, 0.25, -0.5, 0.6, 0.97, 0.99, -1, 1, 1.5, NaN]) console.log("arc " + x + " " + short(Math.asin(x)) + " " + short(Math.acos(x)));
for (const x of [0, -0, 0.3, 0.5, 1, -2, 5, 1e20, Infinity, -Infinity, NaN]) console.log("atan " + x + " " + short(Math.atan(x)));
const sides = [0, -0, 1, -1, 3, -0.5, Infinity, -Infinity];
for (const y of sides) console.log("atan2 " + y + " " + sides.map((x) => short(Math.atan2(y, x))).join(" "));
console.log("cbrt " + [27, -8, 1000, 0, 2, 1e-30, 1e300, Infinity].map((x) => short(Math.cbrt(x))).join(" "));
console.log("hypot " + [Math.hypot(3, 4), Math.hypot(), Math.hypot(-2), Math.hypot(1e200, 1e200), Math.hypot(NaN, Infinity), Math.hypot(NaN, 1), Math.hypot(1, 2, 2)].map(short).join(" "));
console.log("imul " + [Math.imul(3, 4), Math.imul(-5, 12), Math.imul(0xffffffff, 5), Math.imul(0xfffffffe, 5), Math.imul(id(0x7fffffff), 0x7fffffff), Math.imul(id(123456789), 987654321), Math.imul(2.9, 3.9)].join(" "));
console.log("clz32 " + [0, 1, 255, 65536, 0x80000000, -1, 0.5].map((x) => Math.clz32(x)).join(" "));

// A turn in small steps: the sum of squares stays 1.
let worst = 0;
for (let i = 0; i < 1000; i++) {
  const s = Math.sin(i / 37), c = Math.cos(i / 37), off = Math.abs(s * s + c * c - 1);
  if (off > worst) worst = off;
}
console.log("circle " + (worst < 1e-15));
console.log("LANGUAGE_MATH_ANGLES_DONE");
