import { console } from "native:console";
import { JSON } from "native:json";
import { performance } from "native:performance";
import "native:string";

// A JSON text kept inside another one, as a store of texts by key does: an escape at each quote. The time follows the size.
const docs: { id: string; name: string; price: number; tags: string[] }[] = [];
for (let i = 0; i < 4000; i++) docs.push({ id: "p" + i, name: "Produto nº " + i, price: i * 1.5, tags: ["a", "b"] });

const start = performance.now();
const inner = JSON.stringify(docs), outer = JSON.stringify([["products", inner]]), back: unknown = JSON.parse(outer);
const spent = performance.now() - start;
const pair: unknown = Array.isArray(back) ? back[0] : undefined, text: unknown = Array.isArray(pair) ? pair[1] : undefined;
console.log("same", text === inner, inner.length, outer.length);
// It was 14 seconds when each escape copied the whole text again, and is some 50 ms.
console.log("in time", spent < 2000 ? "yes" : "no: " + spent + " ms");

// Texts of every kind of piece, in a fixed order that looks like chance: escapes, UTF-8, halves of a pair apart and together.
const pieces = ["\"", "\\", "\n", "\t", "\b", "\f", "\r", "\u0001", "\u001f", "a", "bcd efg", "ção", "€", "🙂", "\ud83d", "\ude42", "/", "\u007f", "\u2028", ""];
const raw = ["\\\"", "\\\\", "\\/", "\\n", "\\u0041", "\\u00e7", "\\u20ac", "\\ud83d", "\\ude42", "\\ud83d\\ude42", "x", "ç", "🙂", "\ud83d", "\ude42", " ", "\\u0000"];
let seed = 7, sum = 0;
function next(limit: number): number {
  seed = (seed * 1103 + 12345) % 1000003;
  return seed % limit;
}
function codes(value: string): void {
  sum = (sum * 31 + value.length) % 1000000007;
  for (let i = 0; i < value.length; i++) sum = (sum * 31 + value.charCodeAt(i)) % 1000000007;
}
for (let turn = 0; turn < 3000; turn++) {
  let value = "", source = "";
  for (let n = next(9); n > 0; n--) value += pieces[next(pieces.length)] ?? "";
  for (let n = next(9); n > 0; n--) source += raw[next(raw.length)] ?? "";
  const written = JSON.stringify(value), read: unknown = JSON.parse("\"" + source + "\""), again: unknown = JSON.parse(written);
  if (again !== value) console.log("not the same", written);
  codes(written);
  if (typeof read === "string") codes(read);
}
console.log("texts", sum);

// What is left out of an object takes its comma and its name with it, in the beginning, middle and end.
const gone = undefined;
console.log(JSON.stringify({ a: gone, b: 1, c: gone, d: [gone, 2], e: { f: gone }, g: gone }));
console.log(JSON.stringify({ a: gone, b: [], c: { d: gone }, e: ["x", { y: "z" }] }, null, 2));
console.log(JSON.stringify({ b: { a: 1, c: 2 }, a: "é", z: 3 }, ["a", "b"], "--"));
for (const bad of ["\"abc", "\"ab\\", "\"a\\x\"", "\"\\u12\"", "\"\\n\u0001\"", "\"\\n"]) {
  try { JSON.parse(bad); console.log("accepted", bad.length); } catch (error) { console.log(error instanceof SyntaxError); }
}
