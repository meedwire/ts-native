// String equality compares length and bytes: a string may hold NUL, and
// "a\0" is not "a" nor "\0" the empty string (strcmp took them as equal,
// KNOWN_ISSUES §100). ===, !==, ==, switch, includes and indexOf. Compared with Node.
import { console } from "native:console";
import "native:string";

const nul = String.fromCodePoint(0);
const a0 = "a" + nul;
function kind(text: string): string {
  switch (text) {
    case "a": return "plain-a";
    case "": return "empty";
    default: return "other";
  }
}
console.log(kind(a0) + " " + kind(nul) + " " + kind("a") + " " + kind(""));
const loose: unknown = a0;
console.log(String(loose == "a") + " " + String(a0 != "a") + " " + String([a0].includes("a")) + " " + String([a0].indexOf("a")));
const left: string = "a\u0000b"; const right: string = "a\u0000c";
console.log(String(left === right) + " " + String("ab" === "a" + "b") + " " + String(a0.slice(0, 1) === "a"));
const values: unknown[] = [nul, "a" + nul];
console.log(String(nul === "") + " " + String(nul !== "") + " " + String(values[0] === "") + " " + String(values[1] === "a") + " " + String(nul.length));
