import { console } from "native:console";
import "native:string";

// `entries()`, `keys()` and `values()` of an array, and `Object.entries`, consumed by
// `for...of` (with and without destructuring), by spread and by `Array.from`. Compared with Node.

const arr: string[] = ["a", "b", "c"];

let out = "";
for (const [i, ch] of arr.entries()) out += i + "=" + ch + ";";
console.log("entries-destructure", out);

out = "";
for (const pair of arr.entries()) out += pair[0] + "=" + pair[1] + ";";
console.log("entries-pair", out);

out = "";
for (const i of arr.keys()) out += i + ";";
console.log("keys", out);

out = "";
for (const ch of arr.values()) out += ch + ";";
console.log("values", out);

const spreadEntries = [...arr.entries()];
console.log("spread-entries", spreadEntries.length, spreadEntries[1]![0], spreadEntries[1]![1]);
console.log("spread-keys", [...arr.keys()].join(","));
console.log("spread-values", [...arr.values()].join(","));

const fromEntries = Array.from(arr.entries());
console.log("from-entries", fromEntries.length, fromEntries[2]![0], fromEntries[2]![1]);
console.log("from-keys", Array.from(arr.keys()).join(","));

out = "";
for (const [i, ch] of [].entries()) out += i + "=" + ch + ";";
console.log("entries-empty", out === "" ? "none" : out);

out = "";
for (const [i, ch] of arr.entries()) {
  if (i === 0) continue;
  if (i === 2) break;
  out += i + "=" + ch + ";";
}
console.log("entries-break-continue", out);

const obj = { p: 7, q: 8 };
out = "";
for (const [key, value] of Object.entries(obj)) out += key + "=" + value + ";";
console.log("object-entries", out);

// A method called directly on a spread literal (`[...xs].join`): the literal lowers to a call, the receiver is still an array.
console.log("spread-literal-method", [...arr].join("+"), [...arr.keys()].map((i: number): number => i * 2).join(","));
