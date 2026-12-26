import { console } from "native:console";
import "native:string";
import { Map } from "native:map";
import { Set } from "native:set";

function show<T>(label: string, step: IteratorResult<T, unknown>): void { console.log(label, String(step.value), step.done === true); }
const message = (error: unknown): string => error instanceof Error ? `${error.name}: ${error.message}` : "?";
async function later<T>(value: T, turns = 1): Promise<T> { for (let at = 0; at < turns; at++) await null; return value; }

// Values, promises that it gives, and the end.
async function* count(to: number): AsyncGenerator<number, string> { for (let at = 0; at < to; at++) yield later(at, 3); return "fim"; }
for await (const at of count(3)) console.log("for", at);
const some = count(1);
show("next", await some.next());
show("next", await some.next());
show("next", await some.next());

// Asked before it answers: the requests wait in line, in order.
const queue = count(2);
const asked = [queue.next(), queue.next(), queue.next(), queue.next()];
for (const one of await Promise.all(asked)) show("fila", one);

// What `next` sends, `return` and `throw`, with `await` in the `finally`.
async function* guarded(name: string): AsyncGenerator<string, string, string> {
  try {
    const got = yield `${name} 1`;
    console.log(name, "recebeu", got);
    yield await later(`${name} 2`);
  } catch (error) {
    yield `${name} pego ${message(error)}`;
  } finally {
    await later(0);
    console.log(name, "fora");
    yield `${name} limpando`;
  }
  return "normal";
}
const early = guarded("cedo");
show("return", await early.return("x"));
show("return", await early.next("y"));
const inside = guarded("meio");
show("return", await inside.next("ignorado"));
show("return", await inside.next("oi"));
show("return", await inside.return(later("pedido")));
show("return", await inside.next("a"));
show("return", await inside.next("b"));
const failing = guarded("erro");
await failing.next("");
show("throw", await failing.throw(new RangeError("de fora")));
show("throw", await failing.next(""));
show("throw", await failing.next(""));
const never = guarded("nunca");
try { await never.throw(new Error("antes do comeco")); } catch (error) { console.log(message(error)); }
show("throw", await never.next(""));
async function* breaks(): AsyncGenerator<number> { yield 1; await later(0); throw new Error("quebrou"); }
try { for await (const one of breaks()) console.log(one); } catch (error) { console.log(message(error)); }
async function* rejects(): AsyncGenerator<number> { try { yield Promise.reject(new Error("promessa")); } catch (error) { console.log("dentro", message(error)); yield 2; } }
for await (const one of rejects()) console.log(one);
async function* returns(): AsyncGenerator<number, string> { try { return await Promise.reject(new Error("no return")); } catch (error) { console.log("dentro", message(error)); } return later("ok"); }
show("return", await returns().next());

// Leaving the loop waits for the `finally`.
async function* open(name: string): AsyncGenerator<number> { let at = 0; try { while (true) yield at++; } finally { await later(0); console.log("fecha", name, at); } }
for await (const at of open("break")) if (at === 2) break;
async function find(): Promise<number> { for await (const at of open("return")) if (at === 3) return at * 10; return -1; }
console.log(await find());
try { for await (const at of open("throw")) if (at === 1) throw new Error("no laco"); } catch (error) { console.log(message(error)); }
outer: for await (const a of open("a")) for await (const b of open("b")) { if (b === 1) continue outer; if (a === 1) break outer; }

// `yield*`: async and plain ones, lists, what goes in, and the value at the end.
function* plain(): Generator<number, string, string | undefined> { const got = yield 10; console.log("simples recebeu", got); yield 11; return "fim simples"; }
async function* join(): AsyncGenerator<string | number | Promise<number>, void, string> {
  yield* [1, later(2)];
  yield* new Set<string>(["s"]);
  console.log(yield* count(2));
  console.log(yield* plain());
  console.log(yield* guarded("fundo"));
}
const joined = join();
for (let turn = 0; turn < 8; turn++) show("yield*", await joined.next(`v${turn}`));
show("yield*", await joined.throw(new Error("para dentro")));
show("yield*", await joined.return());
show("yield*", await joined.next("z"));
show("yield*", await joined.next("z"));

function* catches(): Generator<number> { try { yield 1; } catch (error) { console.log("simples pegou", message(error)); yield 2; } }
async function* over(from: Iterable<number>): AsyncGenerator<number> { try { yield* from; } catch (error) { console.log("subiu", message(error)); } }
for (const source of [catches(), [5, 6]]) {
  const asked = over(source);
  await asked.next();
  show("throw", await asked.throw(new Error("para o simples")));
  show("throw", await asked.next());
}

// With the types inferred, and an async one that gives what another waits for.
async function* pairs(from: AsyncIterable<number>) { let last: number | undefined; for await (const value of from) { if (last !== undefined) yield [last, value] as const; last = value; } }
for await (const [left, right] of pairs(count(4))) console.log(left + right);

// An own async iterator, inheritance, methods, and a function over any of them.
class Pages {
  constructor(protected readonly many: number) {}
  [Symbol.asyncIterator](): AsyncIterator<string> {
    let at = 0;
    return { next: async () => at < this.many ? { value: `pagina ${await later(at++)}`, done: false } : { value: undefined, done: true } };
  }
}
class Book extends Pages {
  #title: string;
  constructor(title: string, many: number) { super(many); this.#title = title; }
  override async *[Symbol.asyncIterator](): AsyncGenerator<string> { yield this.#title; for (let at = 0; at < this.many; at++) yield `${this.#title} ${at}`; }
  static async *shelf(...books: Book[]): AsyncGenerator<string> { for (const book of books) yield* book; }
}
for await (const page of new Pages(2)) console.log(page);
const book: Pages = new Book("livro", 2);
for await (const page of book) console.log(page);
for await (const page of Book.shelf(new Book("x", 1), new Book("y", 0))) console.log(page);
async function* map<T, U>(from: AsyncIterable<T>, change: (value: T) => U | Promise<U>): AsyncGenerator<Awaited<U>> { for await (const value of from) yield await change(value); }
for await (const size of map(new Pages(2), async (page) => later(page.length))) console.log(size);
console.log((await book[Symbol.asyncIterator]().next()).value);

// `for await` over what is not async: each value is waited for.
for await (const one of [later("a", 5), later("b"), "c"]) console.log(one);
for await (const one of plain()) console.log(one);
for await (const [key, value] of new Map<string, number>([["k", 1]])) console.log(key, value);
try { for await (const one of [later(1), Promise.reject(new Error("na lista"))]) console.log(one); } catch (error) { console.log(message(error)); }
const readers: (() => number)[] = [];
for await (const at of count(3)) readers.push(() => at * 2);
console.log(readers.map((read) => read()).join(" "));

// Many alive at once, with garbage in the middle.
async function* words(seed: number): AsyncGenerator<string> { for (let at = 0; at < 60; at++) { const parts = [seed, at].map((part) => `p${part}`); yield later(parts.join("-")); } }
const sizes = await Promise.all(Array.from({ length: 50 }, async (_, seed) => { let size = 0; for await (const word of words(seed)) size += word.length; return size; }));
console.log(sizes.reduce((a, b) => a + b, 0), sizes[49]);
