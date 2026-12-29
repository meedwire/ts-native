// Every argument of `console.log` is worked out before anything is written, and a later one does not change what an earlier one gave (KNOWN_ISSUES §617).
import { console } from "native:console";
import "native:array";

let r = 0;
function next(): number { r += 1; return 1; }
console.log(r, next(), r);
console.log(`${r}`, next(), `${r}`, r);
console.log("%d %d %d", r, next(), r);

const list = [1];
function grow(): string { list.push(2); return "g"; }
console.log(list.length, grow(), list.length);

function inside(): void {
  let k = 1;
  const change = (): number => { k = 9; return 0; };
  console.log(k, change(), k);
}
inside();

let text = "a";
const longer = (): string => { text = text + "b"; return text; };
console.log(text, longer(), text, longer());

let half = 0.5;
const double = (): number => { half *= 2; return half; };
console.error(half, double(), half);
console.log(half, double(), half);

class Counter {
  private count = 0;
  get turn(): number { this.count += 1; r += 10; return this.count; }
}
const counter = new Counter();
console.log(r, counter.turn, r, counter.turn, r);
