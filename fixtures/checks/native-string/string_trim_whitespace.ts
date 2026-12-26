// trim() takes JavaScript's white space and nothing else: the last byte of "à", "Р" or "丠" is 0xA0, the byte a no-break space ends with.
import { console } from "native:console";
import "native:string";

const words = ["voilà", "à", "Р", "丠", "ação", "😀", "\u2003", "\u180e", "\u200b"];
for (const word of words) {
  console.log("[" + word.trim() + "] [" + ("  " + word + "\t\n").trim() + "] [" + ("  " + word).trimStart() + "] [" + (word + "  ").trimEnd() + "]");
}

const spaces = ["\u0009", "\u000b", "\u000c", "\u0020", "\u00a0", "\u1680", "\u2000", "\u2005", "\u200a", "\u2028", "\u2029", "\u202f", "\u205f", "\u3000", "\ufeff"];
let taken = "";
for (const space of spaces) taken = taken + String((space + "é" + space + space).trim() === "é") + String((space + "x").trimStart() === "x") + String(("x" + space).trimEnd() === "x") + " ";
console.log(taken);
const others = ["\u0085", "\u200b", "\u2007x", "\u2010", "\u202a", "\u2060", "\u3001", "\ufefe"];
let kept = "";
for (const other of others) kept = kept + "[" + ("a" + other).trimEnd().split("a").join("") + "]";
console.log(kept === "[" + others.join("][") + "]");
