// A number halfway between two texts with the same digits, both of which read back to it, takes the one with the even last digit, as V8 does.
// It took the higher one. Output checked against Bun.
import { console } from "native:console";
import "native:string";

const ties = [136074114435559.125, 2793975056450.15625, 146646317202652.625, 3184646026822.40625, 76616809803252.625, 834247512200691.25, 4503599627370497.5, 834247512200691.75];
for (const value of ties) console.log(String(value), String(-value));

// Thousands of fractions with few bits after the point, where the ties are: the sum of the codes says whether one text changed.
let seed = 12345;
function next(): number { seed = (seed * 16807) % 2147483647; return seed; }
const powers = [1, 2, 4, 8, 16, 64, 256, 1024, 4096, 1048576];
let sum = 0;
for (let i = 0; i < 4000; i++) {
  const whole = next() * (next() % 1000000), cut = powers[next() % 10] ?? 1;
  const value = i % 4 === 0 ? whole / cut : i % 4 === 1 ? next() / next() : i % 4 === 2 ? whole * next() * next() : 1 / (whole + 1) / next();
  const text = String(value);
  for (let at = 0; at < text.length; at++) sum = (sum * 31 + text.charCodeAt(at)) % 1000000007;
}
console.log(sum);
