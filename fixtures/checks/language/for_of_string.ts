import { console } from "native:console";
import "native:string";

// `for (const ch of s)` iterates a string by CODE POINT, as the language does: "abc" is 3 steps,
// "あい" is 2 and "😀" is 1. Compared with Node. No `.length` of a non-ASCII string is printed
// (string length is in UTF-8 bytes here, KNOWN_ISSUES §260).

const join = (s: string): string => {
  let out = "";
  let count = 0;
  for (const ch of s) {
    out = out + (count === 0 ? "" : "|") + ch;
    count = count + 1;
  }
  return count + ":" + out;
};

const first = (): string => "xyz";

const pick = (s: string | undefined): string => {
  if (s === undefined) return "none";
  let out = "";
  for (const ch of s) out = out + ch + ".";
  return out;
};

console.log("literal", join("abc"));
console.log("empty", join(""));
console.log("two-byte", join("aç"));
console.log("three-byte", join("あい"));
console.log("four-byte", join("😀"));
console.log("mixed", join("a😀ç!あ"));

const variable: string = "hello";
let acc = "";
for (const ch of variable) acc = acc + ch.toUpperCase();
console.log("variable", acc);

let ret = "";
for (const ch of first()) ret = ret + ch + ";";
console.log("return", ret);

console.log("narrowed", pick("ab"), pick(undefined));

let skipped = "";
for (const ch of "a-b-c-d") {
  if (ch === "-") continue;
  if (ch === "d") break;
  skipped = skipped + ch;
}
console.log("break-continue", skipped);

let nested = "";
for (const a of "ab") {
  for (const b of "12") nested = nested + a + b + ";";
}
console.log("nested", nested);

const fns: Array<() => string> = [];
for (const ch of "pqr") fns.push(() => ch + "!");
console.log("closure", fns[0]!() + fns[1]!() + fns[2]!());

let lastOuter = "";
outer: for (const a of "あい") {
  for (const b of "xy") {
    if (b === "y") continue outer;
    lastOuter = lastOuter + a + b + ",";
  }
}
console.log("labelled", lastOuter);

let steps = 0;
const grown = "ab";
for (const ch of grown + "😀") steps = steps + (ch === "😀" ? 10 : 1);
console.log("expression", steps);
