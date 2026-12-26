// `fn.bind(thisValue, ...bound)`: a new function calling fn with that `this`
// and the bound arguments first; a bound function bound again keeps its first
// `this`. Methods, plain functions and arrows. Compared with Node.
import { console } from "native:console";
import { EventEmitter } from "native:events";

class Counter {
  count = 0;
  add(step: number): number {
    this.count += step;
    return this.count;
  }
}
const counter = new Counter();
const add = counter.add.bind(counter);
console.log(add(2), add(3), counter.count, typeof add);

function greet(this: { name: string }, greeting: string, mark: string): string {
  return greeting + " " + this.name + mark;
}
const hi = greet.bind({ name: "ana" }, "oi");
console.log(hi("!"), hi("?"));
const again = hi.bind({ name: "bia" }, "?!");
console.log(again());

const parts: string[] = ["a", "b"];
function join(this: { sep: string }, ...items: string[]): string {
  return items.join(this.sep);
}
const joined = join.bind({ sep: "-" }, ...parts, "c");
console.log(joined("d", "e"));

const sum = (a: number, b: number): number => a + b;
console.log(sum.bind(null, 1)(41));

const emitter = new EventEmitter();
const other = new Counter();
emitter.on("step", other.add.bind(other));
emitter.emit("step", 5);
emitter.emit("step", 7);
console.log(other.count);
