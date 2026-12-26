import { console } from "native:console";

// Rest parameters, spread in calls and `fn.apply`, with JavaScript semantics:
// the rest array holds exactly the arguments passed (also past the registers),
// a function called through a value receives what the caller passed, and
// `apply`/spread place a runtime-sized argument list. Checked against Node.

function count(...items: number[]): string {
  let sum = 0;
  for (const item of items) sum += item;
  return items.length + ":" + sum;
}
console.log("rest none " + count());
console.log("rest three " + count(1, 2, 3));
console.log("rest ten " + count(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));

function tail(head: string, ...rest: string[]): string {
  return head + "|" + rest.join(",") + "|" + rest.length;
}
console.log("after fixed " + tail("a") + " " + tail("a", "b", "c"));

const viaValue: (...items: number[]) => string = count;
console.log("rest via value " + viaValue(4, 5));

const arrow = (...values: string[]): number => values.length;
console.log("rest arrow " + arrow("x", "y", "z", "w"));

function add3(a: number, b: number, c: number): number {
  return a + b + c;
}
const triple: [number, number, number] = [1, 2, 3];
console.log("spread call " + add3(...triple));
const pair: [number, number] = [20, 30];
console.log("spread mixed " + add3(10, ...pair));
const many: number[] = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
console.log("spread into rest " + count(...many, 100));

console.log("apply " + add3.apply(null, [7, 8, 9]));

interface Target {
  base: number;
}
function scaled(this: Target, factor: number, offset: number): number {
  return this.base * factor + offset;
}
console.log("apply this " + scaled.apply({ base: 6 }, [7, 1]));

function missing(a?: number, b?: number): string {
  return `${a},${b}`;
}
const short: [number] = [1];
console.log("apply short " + missing.apply(null, short));

// The Node test helper pattern: a wrapper that forwards `this` and every argument.
type Forward = (this: Target, ...args: number[]) => string;
function wrap(fn: Forward): Forward {
  let calls = 0;
  return function (this: Target, ...args: number[]): string {
    calls++;
    return fn.apply(this, args) + "#" + calls;
  };
}
const wrapped = wrap(function (this: Target, ...args: number[]): string {
  return this.base + ":" + args.length;
});
const host: Target & { run: Forward } = { base: 9, run: wrapped };
console.log("forwarding " + host.run(1, 2, 3) + " " + host.run());

class Logger {
  prefix = ">";
  line(...parts: string[]): string {
    return this.prefix + parts.join(" ");
  }
}
console.log("rest method " + new Logger().line("a", "b"));

async function gather(...values: number[]): Promise<number> {
  await 0;
  return values.length;
}
async function report(): Promise<void> {
  console.log("rest async " + (await gather(1, 2, 3)));
  console.log("REST_SPREAD_DONE");
}
report();
