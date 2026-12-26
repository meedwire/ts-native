// A value with its own `[Symbol.iterator]`: `for...of`, spread, destructuring, and `return()` when the walk ends early.
import { console } from "native:console";
import { JSON } from "native:json";
import { Set } from "native:set";
import "native:string";

function show(label: string, value: unknown): void { console.log(`${label}: ${JSON.stringify(value)}`); }

let log: string[] = [];

class Range {
  constructor(private readonly from: number, private readonly to: number) {}
  [Symbol.iterator](): Iterator<number> {
    let at = this.from;
    const end = this.to;
    return {
      next(): IteratorResult<number> { return at < end ? { value: at++, done: false } : { value: undefined, done: true }; },
    };
  }
}
let sum = 0;
for (const n of new Range(0, 5)) sum += n;
show("for of", sum);
const range = new Range(1, 4);
show("spread", [...range, 0, ...range]);
show("arguments", Math.max(...range));
const [a, , c = 9, d = 7] = range;
show("destructured", [a, c, d]);
const [first, ...rest] = range;
show("rest", [first, rest]);
show("from", [Array.from(range), Array.from(range, (n) => n * 2), new Set<number>([...range]).size]);
for (const n of new Range(3, 3)) show("never", n);

// `return()` is called when the walk ends before the iterator, and not when the iterator ends.
class Lines {
  constructor(readonly name: string, readonly count: number) {}
  [Symbol.iterator](): Iterator<string> {
    const { name, count } = this;
    let at = 0;
    return {
      next(): IteratorResult<string> { log.push(`next ${at}`); return at < count ? { value: `${name}${at++}`, done: false } : { value: undefined, done: true }; },
      return(): IteratorResult<string> { log.push("return"); return { value: undefined, done: true }; },
    };
  }
}
function walk(how: "all" | "break" | "return" | "throw"): string {
  log = [];
  try {
    for (const line of new Lines(how, 2)) {
      if (how === "break") break;
      if (how === "return") return `early ${line} ${log.join()}`;
      if (how === "throw") throw new RangeError(line);
      log.push(line);
    }
    log.push("end");
  } catch (error) {
    log.push(error instanceof RangeError ? `caught ${error.message}` : "other");
  }
  return log.join();
}
show("ways out", [walk("all"), walk("break"), walk("return"), log, walk("throw")]);
log = [];
const [one] = new Lines("one", 3);
show("destructuring returns", [one, log]);
log = [];
const [p, q, r] = new Lines("two", 2);
show("destructuring ends", [p, q, r ?? "none", log]);

// Labels and `continue` over two walks.
log = [];
outer: for (const x of new Lines("x", 3)) {
  for (const y of new Lines("y", 3)) {
    if (y === "y1") continue outer;
    if (x === "x2") break outer;
    log.push(x + y);
  }
}
show("labels", log);

// An iterator that throws is not asked to return.
class Broken {
  [Symbol.iterator](): Iterator<number> {
    return { next(): IteratorResult<number> { throw new TypeError("broken"); }, return(): IteratorResult<number> { log.push("no"); return { value: undefined, done: true }; } };
  }
}
log = [];
try { for (const n of new Broken()) show("never", n); } catch (error) { log.push(error instanceof TypeError ? error.message : "other"); }
show("next throws", log);

// The iterator is its own iterable, a subclass keeps it, an object literal has one, and the elements are objects.
class Countdown {
  private left: number;
  constructor(start: number) { this.left = start; }
  next(): IteratorResult<{ readonly n: number }> { this.left -= 1; return this.left >= 0 ? { value: { n: this.left }, done: false } : { value: undefined, done: true }; }
  [Symbol.iterator](): this { return this; }
}
class Loud extends Countdown { shout(): string { return [...this].map(({ n }) => `${n}!`).join(" "); } }
const taken: number[] = [];
for (const { n } of new Countdown(3)) taken.push(n);
show("own iterable", [taken, new Loud(3).shout()]);
const literal = { items: ["i", "j"], [Symbol.iterator](): Iterator<string> { let at = 0; const { items } = this; return { next: () => at < items.length ? { value: items[at++] ?? "", done: false } : { value: undefined, done: true } }; } };
show("literal", [...literal].concat(Object.keys(literal)));

// Garbage in the middle, captured loop variables, and inside an async function.
let long = 0;
const readers: Array<() => number> = [];
for (const n of new Range(0, 20000)) { const text = `${n}-${n}`; long += text.length; if (n % 5000 === 0) readers.push(() => n); }
show("many", [long, readers.map((read) => read())]);
async function later(): Promise<void> {
  const got: string[] = [];
  log = [];
  for (const line of new Lines("a", 3)) {
    got.push(await Promise.resolve(line));
    if (got.length === 2) break;
  }
  show("async", [got, log]);
}
void later();
