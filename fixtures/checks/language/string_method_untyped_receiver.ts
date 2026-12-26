// A string method called on an element the checker types as `any` (an array
// narrowed by Array.isArray: `readonly string[] & any[]`, or `unknown` narrowed
// to `any[]`): the string operation when the value is a string at run time,
// the object's own method otherwise (with `this`), a TypeError when there is
// none. Checked against Node.
import { console } from "native:console";
import "native:string";

function firstTrimmed(list: readonly string[]): string {
  if (!Array.isArray(list)) return "";
  for (const item of list) return item.trim().toUpperCase().slice(0, 5) + "|" + item.padStart(8, ".") + "|" + item.indexOf("b");
  return "";
}
console.log(firstTrimmed(["  abc  "]));

class Custom {
  label = "custom";
  includes(text: string): boolean { return text === this.label; }
  at(index: number): string { return this.label + index; }
  split(separator: string): string[] { return [this.label, separator]; }
}

function describe(value: unknown): string {
  if (!Array.isArray(value)) return "not an array";
  const first = value[0];
  return String(first.includes("custom")) + " " + String(first.at(-1)) + " " + first.split(",").length;
}
console.log(describe(["a,x,custom"]));
console.log(describe([new Custom()]));

function call(value: unknown): string {
  if (!Array.isArray(value)) return "";
  try {
    return value[0].trim();
  } catch (error) {
    return error instanceof TypeError ? "TypeError" : "other";
  }
}
console.log(call([{ name: "plain" }]), call(["  ok "]));
