// `===` and `!==` of every pair of kinds of value: only the same thing, the same text or the same number are equal.
import { console } from "native:console";
import "native:string";

function same(a: unknown, b: unknown): boolean { return a === b; }
function other(a: unknown, b: unknown): boolean { return a !== b; }
const zero = Math.min(0, -0), half = 1 / 2, big = Math.pow(2, 70), infinity = 1 / Math.abs(zero), nan = infinity - infinity;
const object = { x: 1 }, list = [1], fn = (): number => 1;
const word = "seventeen bytes..", built = ["seventeen ", "bytes.."].join("");
const values: unknown[] = [
  0, zero, 1, -1, half, Number("0.5"), big, Math.pow(2, 70), infinity, -infinity, nan, true, false, null, undefined,
  "", "a", "a\0", "a\0b", "1", "0.5", word, built, "seventeen bytes.!", "Seventeen bytes..", "ção", ["ç", "ão"].join(""),
  object, { x: 1 }, list, [1], fn, new Error("a"),
];
let odd = 0;
values.forEach((a, i) => {
  let row = "";
  values.forEach((b, k) => { if (same(a, b)) row += `${k} `; if (same(a, b) === other(a, b)) odd++; if (same(a, b) !== same(b, a)) odd++; });
  console.log(`${i}: ${row}`);
});
console.log(`odd ${odd}`);
let found = 0;
for (let n = 0; n < 40; n++) {
  const text = "x".repeat(n);
  for (let k = 0; k < n; k++) if (same(text, `${text.slice(0, k)}y${text.slice(k + 1)}`)) found++;
  if (!same(text, ["", text].join(""))) found++;
}
console.log(`found ${found}`);
