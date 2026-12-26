// A named function expression sees its own name inside its body: the closure
// itself (one binding per evaluation), as in JavaScript. Compared with Node.
import { console } from "native:console";
import { EventEmitter } from "native:events";

const factorial = function fact(n: number): number {
  return n <= 1 ? 1 : n * fact(n - 1);
};
console.log(factorial(6));

const emitter = new EventEmitter();
let hits = 0;
emitter.on("tick", function onTick(): void {
  hits += 1;
  emitter.removeListener("tick", onTick);
});
emitter.emit("tick");
emitter.emit("tick");
console.log(hits, emitter.listenerCount("tick"));

const made: Array<() => unknown> = [];
for (let i = 0; i < 3; i++) {
  made.push(function self(): unknown {
    return self;
  });
}
console.log(made[0]!() === made[0], made[1]!() === made[1], made[0]!() === made[1]);

function outer(label: string): () => string {
  let count = 0;
  return function again(): string {
    count += 1;
    const later = (): string => count < 3 ? again() : label + ":" + count;
    return later();
  };
}
console.log(outer("x")());

const shadow = function named(named: number): number {
  return named * 2;
};
console.log(shadow(21));

interface Counter { total: number; bump(this: Counter, times: number): number }
const counter: Counter = {
  total: 0,
  bump: function step(this: Counter, times: number): number {
    this.total += 1;
    return times > 1 ? step.call(this, times - 1) : this.total;
  },
};
console.log(counter.bump(4));
