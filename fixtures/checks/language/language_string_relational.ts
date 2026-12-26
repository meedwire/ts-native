// `<`, `<=`, `>`, `>=` between strings compare their contents (code point
// order, then length), whatever the static type of the operands. Compared
// with Node. (A string against a number is still open: KNOWN_ISSUES §86.)
import { console } from "native:console";
import { JSON } from "native:json";

function all(a: string | number, b: string | number): string {
  return (a < b ? "1" : "0") + (a <= b ? "1" : "0") + (a > b ? "1" : "0") + (a >= b ? "1" : "0");
}

function typed(a: string, b: string): string {
  return (a < b ? "1" : "0") + (a <= b ? "1" : "0") + (a > b ? "1" : "0") + (a >= b ? "1" : "0");
}

function built(a: unknown, b: unknown): string {
  const left = "" + a;
  const right = "" + b;
  return String(left < right) + " " + String(left > right);
}

const pairs: Array<[string, string]> = [
  ["b", "a"], ["a", "b"], ["a", "a"], ["", "a"], ["", ""],
  ["ab", "abc"], ["abc", "ab"], ["Z", "a"], ["10", "9"], ["9", "10"],
  ["é", "z"], ["日本", "日"], ["a\u0000", "a"],
];
for (const [a, b] of pairs) {
  console.log(JSON.stringify(a) + " " + JSON.stringify(b) + " " + all(a, b) + " " + typed(a, b));
}
console.log(built("b", "a") + " | " + built(10, 9) + " | " + built(9, 10));

// Numbers still compare as numbers when the static type is a union.
console.log(all(10, 9) + " " + all(9, 10) + " " + all(2.5, 2.5) + " " + all(-1, 0));

// In conditions and loops, not only as values.
let word = "a";
let steps = 0;
while (word < "aaaa") {
  word = word + "a";
  steps++;
}
console.log(word + " " + steps);
const letters = ["delta", "alpha", "charlie", "bravo"];
let smallest = letters[0]!;
for (const letter of letters) if (letter < smallest) smallest = letter;
console.log(smallest);
const label = "m" >= "n" ? "after" : "before";
console.log(label);
