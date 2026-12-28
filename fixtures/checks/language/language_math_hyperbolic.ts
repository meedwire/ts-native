// Math.sinh/cosh/tanh/asinh/acosh/atanh/expm1/log1p/fround against Node: the special values as they are written, the rest to
// 14 digits; fround exactly.
import { console } from "native:console";

function short(value: number): string {
  return value === 0 ? (1 / value < 0 ? "-0" : "0") : value.toPrecision(14);
}

const all = [0, -0, 1e-20, -1e-10, 1e-5, 0.1, -0.3, 0.35, 0.5, -0.9, 1, -1, 1.1, 1.8, -2, 2.5, 5, -12, 21.9, 22.5, 100, -300, 709.5, 710.2, -711, 1e9, 1e300, Infinity, -Infinity, NaN];
for (const x of all) console.log("exp " + x + " " + short(Math.sinh(x)) + " " + short(Math.cosh(x)) + " " + short(Math.tanh(x)) + " " + short(Math.expm1(x)));
for (const x of all) console.log("log " + x + " " + short(Math.asinh(x)) + " " + short(Math.acosh(x)) + " " + short(Math.atanh(x)) + " " + short(Math.log1p(x)));
for (const x of [0, -0, 1, 0.1, -5.05, 16777217, 16777219, 1.401298464324817e-45, 7e-46, 7.1e-46, 1e-40, -1.17549435e-38, 3.4028235e38, 3.4028235677973366e38, 3.4028235677973362e38, 1e300, -Infinity, NaN]) {
  console.log("fround " + x + " " + (Math.fround(x) === 0 ? short(Math.fround(x)) : String(Math.fround(x))));
}

// The way there and back.
let worst = 0;
for (let i = 1; i < 2000; i++) {
  const x = i / 100;
  for (const back of [Math.asinh(Math.sinh(x)), Math.log1p(Math.expm1(x)), i < 1800 && i > 100 ? Math.acosh(Math.cosh(x)) : x]) {
    const off = Math.abs(back - x) / x;
    if (off > worst) worst = off;
  }
}
console.log("back " + (worst < 1e-14));
console.log("LANGUAGE_MATH_HYPERBOLIC_DONE");
