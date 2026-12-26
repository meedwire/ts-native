// Object literals whose key lists joined to the same text: `{}` and `{ "": v }`,
// `{ "a|b": v }` and `{ a, b }`. Each must keep its own keys and values (the
// shape descriptor once came from the joined list, and the second object got
// the first one's key list). Compared with Node.
import { console } from "native:console";
import "native:string";

const empty = {};
const blank = { "": "x" };
const piped = { "a|b": 1 };
const pair = { a: 2, b: 3 };

function describe(label: string, value: object): void {
  const entries = Object.entries(value);
  let out = label + " " + entries.length;
  let index = 0;
  while (index < entries.length) {
    out += " [" + entries[index]![0] + "]=" + entries[index]![1];
    index += 1;
  }
  console.log(out);
}

describe("empty", empty);
describe("blank", blank);
describe("piped", piped);
describe("pair", pair);
console.log("blank read " + blank[""]);
console.log("piped read " + piped["a|b"]);
console.log("pair read " + pair.a + " " + pair.b);
