import { console } from "native:console";
import { JSON } from "native:json";
import { Set } from "native:set";
import "native:string";

function show<T>(label: string, step: IteratorResult<T, unknown>): void { console.log(label, String(step.value), step.done === true); }

// One value at a time, and the end.
function* count(to: number): Generator<number, string> {
  for (let at = 0; at < to; at++) yield at;
  return "fim";
}
for (const at of count(3)) console.log("for", at);
const some = count(2);
for (let turn = 0; turn < 4; turn++) show("next", some.next());
console.log(JSON.stringify([...count(3), 9, ...count(2)]));
const [first, , third, fourth] = count(3);
console.log(first, third, fourth);
const [head, ...rest] = count(4);
console.log(head, JSON.stringify(rest));
console.log(Math.max(...count(5)));

// What `next` sends is the value of the `yield`.
function* talk(): Generator<string, number, number> {
  const one = yield "um?";
  const two = one + (yield `dois? ${one}`);
  console.log("soma", two);
  return two * (yield "ultimo?");
}
const chat = talk();
show("talk", chat.next(100));
show("talk", chat.next(2));
show("talk", chat.next(3));
show("talk", chat.next(4));
show("talk", chat.next(5));

// The parameters are evaluated at the call, the body at the first `next`.
function* late(at: number, step = (console.log("padrao"), 2), { to } = { to: at + step * 2 }): Generator<number> {
  console.log("corpo");
  for (let now = at; now <= to; now += step) yield now;
}
const lazy = late(1);
console.log("criado");
console.log(JSON.stringify([...lazy]), JSON.stringify([...late(5, 1, { to: 7 })]));

// `return`: before the start, inside a `try`, with a `yield` in the `finally`, after the end.
function* guarded(name: string): Generator<string, string> {
  try {
    yield `${name} 1`;
    try { yield `${name} 2`; } finally { console.log(name, "dentro"); }
    yield `${name} 3`;
  } catch (error) {
    yield `${name} pego ${error instanceof Error ? error.message : "?"}`;
  } finally {
    console.log(name, "fora");
    yield `${name} limpando`;
    console.log(name, "limpo");
  }
  return "normal";
}
const early = guarded("cedo");
show("return", early.return("x"));
show("return", early.next());
const inside = guarded("meio");
inside.next();
show("return", inside.next());
show("return", inside.return("pedido"));
show("return", inside.next());
show("return", inside.next());
show("return", inside.return("de novo"));

// `throw`: before the start, caught, not caught, after the end.
const failing = guarded("erro");
failing.next();
show("throw", failing.throw(new Error("de fora")));
show("throw", failing.next());
show("throw", failing.next());
for (const at of [0, 1]) {
  const walk = count(3);
  if (at === 1) walk.next();
  try { walk.throw(new RangeError(`sem dono ${at}`)); } catch (error) { console.log(error instanceof RangeError, error instanceof Error ? error.message : ""); }
  show("throw", walk.next());
  try { walk.throw(new Error("depois")); } catch (error) { console.log(error instanceof Error ? error.message : ""); }
}
function* breaks(): Generator<number> { yield 1; throw new Error("quebrou"); }
try { for (const one of breaks()) console.log(one); } catch (error) { console.log(error instanceof Error ? error.message : ""); }

// The `finally` of the generator runs when the loop leaves.
function* open(name: string): Generator<number> { let at = 0; try { while (true) yield at++; } finally { console.log("fecha", name, at); } }
for (const at of open("break")) if (at === 2) break;
function find(): number { for (const at of open("return")) if (at === 3) return at * 10; return -1; }
console.log(find());
try { for (const at of open("throw")) if (at === 1) throw new Error("no laco"); } catch (error) { console.log(error instanceof Error ? error.message : ""); }
outer: for (const a of open("a")) for (const b of open("b")) { if (b === 1) continue outer; if (a === 1) break outer; }
const [only] = open("lista");
console.log(only);

// While it runs it does not run again.
let itself: Generator<number> | null = null;
function* again(): Generator<number> { try { itself?.next(); } catch (error) { console.log(error instanceof TypeError); } yield 7; }
itself = again();
show("again", itself.next());

// `yield*`: lists, text, own iterators and generators; `return` and `throw` go in.
function* join(): Generator<string | number, void> {
  yield* [1, 2];
  yield* [..."ab"];
  yield* new Set<string>(["s"]);
  const end = yield* count(2);
  yield end;
  const seen = yield* guarded("fundo");
  yield seen;
}
const joined = join();
for (let turn = 0; turn < 9; turn++) show("yield*", joined.next());
show("yield*", joined.throw(new Error("para dentro")));
show("yield*", joined.return());
show("yield*", joined.next());
show("yield*", joined.next());
function* deep(level: number): Generator<number, number> { if (level === 0) { yield 0; return 1; } return 1 + (yield* deep(level - 1)); }
const depth = deep(50);
show("deep", depth.next());
show("deep", depth.next());
function* catches(): Generator<number, void> { try { yield* breaks(); } catch (error) { console.log("em volta", error instanceof Error ? error.message : ""); yield 2; } }
console.log(JSON.stringify([...catches()]));

// Methods, inheritance, private, static, in a literal, as a value.
class Shelf {
  #items: string[] = [];
  static *names(): Generator<string> { yield "estante"; yield "prateleira"; }
  add(item: string): this { this.#items.push(item); return this; }
  *[Symbol.iterator](): Generator<string> { for (const item of this.#items) yield item; }
  *pairs(): Generator<[number, string]> { let at = 0; for (const item of this) yield [at++, item]; }
  *#hidden(): Generator<number> { yield this.#items.length; }
  size(): number { for (const size of this.#hidden()) return size; return 0; }
}
class LoudShelf extends Shelf {
  override *pairs(): Generator<[number, string]> { for (const [at, item] of super.pairs()) yield [at * 10, item.toUpperCase()]; yield [-1, "!"]; }
}
const shelf = new Shelf().add("a").add("b"), loud: Shelf = new LoudShelf().add("c").add("d");
console.log(JSON.stringify([...shelf]), JSON.stringify([...shelf.pairs()]), shelf.size(), JSON.stringify([...Shelf.names()]));
for (const [at, item] of loud.pairs()) console.log(at, item);
const tools = { base: 3, *twice(): Generator<number> { yield this.base; yield this.base * 2; } };
console.log(JSON.stringify([...tools.twice()]));
const squares = function* (to: number): Generator<number> { for (let at = 1; at <= to; at++) yield at * at; };
console.log(JSON.stringify([...squares(4)]));

// Generic, over any iterable, one inside the other, and closures over the variables of the body.
function* map<T, U>(from: Iterable<T>, change: (value: T) => U): Generator<U> { for (const value of from) yield change(value); }
function* take<T>(from: Iterable<T>, many: number): Generator<T> { if (many <= 0) return; for (const value of from) { yield value; if (--many === 0) return; } }
console.log(JSON.stringify([...take(map(open("tubo"), (at) => at * at), 4)]), JSON.stringify([...map([1, 2], String)]), JSON.stringify([...map(shelf, (item) => item + item)]));
function* readers(): Generator<() => number> { for (let at = 0; at < 3; at++) { const own = at * 2; yield () => own + at; } }
console.log(JSON.stringify([...readers()].map((read) => read())));

// Jumps, labels and choices around a `yield`.
function* maze(): Generator<number, string, boolean> {
  outer: for (let a = 0; ; a++) {
    for (const b of [1, 2, 3]) {
      switch (b) { case 2: if (yield a * 10 + b) continue outer; break; default: if (a === 2 && (yield 99)) break outer; }
    }
  }
  return (yield 5) ? "sim" : "nao";
}
const walk = maze();
show("maze", walk.next());
for (const go of [true, false, true, true, false]) show("maze", walk.next(go));

// Many alive at once, with garbage in the middle.
function* words(seed: number): Generator<string> { for (let at = 0; at < 300; at++) { const parts = [seed, at].map((part) => `p${part}`); yield parts.join("-"); } }
const alive = Array.from({ length: 200 }, (_, seed) => words(seed));
let length = 0, last = "";
for (let turn = 0; turn < 300; turn++) for (const one of alive) { const step = one.next(); if (step.done !== true) { length += step.value.length; last = step.value; } }
console.log(length, last);

// Inside `async`: the generator stays where it was between two waits.
async function wait<T>(value: T): Promise<T> { return value; }
async function main(): Promise<void> {
  let total = 0;
  for (const at of count(4)) total += await wait(at);
  console.log("async", total);
  for (const promise of map([1, 2, 3], wait)) console.log("async", await promise);
  try { for (const at of open("async")) { await wait(at); if (at === 1) throw new Error("no meio"); } } catch (error) { console.log(error instanceof Error ? error.message : ""); }
}
await main();
