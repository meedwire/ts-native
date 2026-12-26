import { console } from "native:console";
import "native:string";
import { Set } from "native:set";

// Every consumer of a `string` iterates by CODE POINT, as the language does: spread, array
// destructuring (with rest), Array.from (with map), new Set and `f(...s)`. Compared with Node. No
// `.length` of a non-ASCII string is printed, only of arrays (string length is UTF-8 bytes, §260).

const show = (items: string[]): string => items.length + ":" + items.join("|");

const samples: string[] = ["abc", "", "あい", "😀a", "aç"];

for (const s of samples) console.log("spread", show([...s]));

const head = (s: string): string => {
  const [a, b] = s;
  return a + "/" + b;
};
console.log("destructure", head("xy"));
console.log("destructure", head("あい"));
console.log("destructure", head("😀a"));

const split = (s: string): string => {
  const [h, ...t] = s;
  return h + ">" + show(t);
};
console.log("rest", split("xyz"));
console.log("rest", split("あい😀"));

console.log("from", show(Array.from("abc")));
console.log("from", show(Array.from("あい")));
console.log("from", show(Array.from("😀a")));
console.log("from-map", show(Array.from("あい", (ch, index) => index + ch)));

const unique = new Set<string>("aab");
console.log("set", unique.size);
console.log("set", new Set<string>("あいあ").size);

const joined = (...parts: string[]): string => parts.length + ":" + parts.join("+");
console.log("call", joined(..."xyz"));
console.log("call", joined(..."あ😀"));

console.log("mixed", show(["<", ..."あい", ">", ...["p", "q"]]));

const chars = [..."a😀b"];
for (let i = 0; i < chars.length; i++) console.log("indexed", i, chars[i]);

const maybe = (s: string | undefined): string => (s === undefined ? "none" : show([...s]));
console.log("narrowed", maybe("あa"));
console.log("narrowed", maybe(undefined));
