// `using` and `await using`: what a block holds is freed when it ends, the last one first, by whatever way it ends.
// Compared to Node 24: Node 22 does not read the syntax.
import "native:string";
import { console } from "native:console";
import process from "native:process";

let log: string[] = [];
const done = (name: string): void => { console.log(name + ": " + log.join(" ")); log = []; };
const text = (e: unknown): string => e instanceof Error ? e.name + "(" + e.message + ")" : String(e);

class Lock {
  protected uses = 0;
  constructor(readonly name: string) { log.push("+" + name); }
  use(): this { this.uses += 1; return this; }
  [Symbol.dispose](): void { log.push("-" + this.name + this.uses); }
}
class Loud extends Lock {
  override [Symbol.dispose](): void { log.push("loud"); super[Symbol.dispose](); }
}
class Broken extends Lock {
  override [Symbol.dispose](): void { log.push("!" + this.name); throw new RangeError("free " + this.name); }
}
class Later {
  constructor(readonly name: string) { log.push("+" + name); }
  async [Symbol.asyncDispose](): Promise<void> { log.push("~" + this.name); await null; log.push("-" + this.name); }
}
class BrokenLater extends Later {
  override async [Symbol.asyncDispose](): Promise<void> { await null; throw new RangeError("free " + this.name); }
}

function order(): string {
  using a = new Lock("a");
  using b = new Loud("b"), c = new Lock("c");
  a.use().use(); c.use();
  log.push("body");
  return (log.push("value"), b.name);
}
log.push(order()); done("order");

function ways(which: string): string {
  for (let i = 0; i < 3; i += 1) {
    using one = new Lock("i" + i);
    if (which === "continue" && i === 0) continue;
    if (which === "break") break;
    if (which === "return") return "early " + one.name;
    if (which === "throw") throw new Error("body");
    log.push("end" + i);
  }
  return "late";
}
for (const which of ["none", "continue", "break", "return", "throw"]) {
  try { log.push(ways(which)); } catch (e) { log.push(text(e)); }
  done(which);
}

function maybe(has: boolean): void {
  using a = has ? new Lock("a") : null;
  using b = has ? undefined : new Lock("b");
  using none = null;
  log.push(a === null ? "null" : a.name, b === undefined ? "undefined" : b.name, String(none));
}
maybe(true); maybe(false); done("maybe");

function second(): void {
  using a = new Lock("a");
  using b = ((): Lock => { throw new Error("no b"); })();
  log.push("never", a.name, b.name);
}
try { second(); } catch (e) { log.push(text(e)); }
done("not made");

const tell = (e: unknown): void => {
  if (e instanceof SuppressedError) { log.push(e.name, "[" + e.message + "]"); tell(e.error); log.push("over"); tell(e.suppressed); } else log.push(text(e));
};
function broken(body: boolean): void {
  using a = new Broken("a");
  using b = new Lock("b");
  using c = new Broken("c");
  if (body) throw new TypeError("body " + a.name + b.name + c.name);
}
for (const body of [false, true]) {
  try { broken(body); } catch (e) { tell(e); }
  done("broken " + body);
}
function brokenReturn(): number { using a = new Broken("a"); return a.name.length; }
try { log.push(String(brokenReturn())); } catch (e) { tell(e); }
done("broken return");
const made = new SuppressedError(new Error("x"), "y", "both");
log.push(String(made instanceof Error), String(made instanceof TypeError), String(made)); tell(made); done("made");

function hoisted(): () => string {
  log.push(early());
  using held = new Lock("held");
  const late = (): string => held.name + held.use().name;
  log.push(early());
  return late;
  function early(): string { return "early"; }
}
log.push(hoisted()()); done("closure");

interface Closes extends Disposable { readonly at: number }
const literal = (at: number): Closes => ({ at, [Symbol.dispose]() { log.push("literal" + this.at); } });
for (using one of [literal(1), literal(2), literal(3)]) {
  if (one.at === 2) continue;
  log.push("turn" + one.at);
}
outer: for (const a of [1, 2]) {
  for (using b of [literal(a * 10), literal(a * 10 + 1)]) { if (b.at === 10) continue outer; if (b.at === 20) break outer; }
}
literal(9)[Symbol.dispose]();
{ using block = literal(4); log.push("block" + block.at); }
done("loops");

function* steps(): Generator<number> { using a = new Lock("g"); yield a.name.length; yield 2; }
for (const step of steps()) { log.push(String(step)); break; }
log.push([...steps()].join()); done("generator");

// With the collector in the middle: what is held lives until it is freed.
class Big implements Disposable {
  readonly data: number[] = [];
  constructor(at: number) { for (let i = 0; i < 50; i += 1) this.data.push(at + i); }
  [Symbol.dispose](): void { total += this.data[49]!; }
}
let total = 0;
for (let at = 0; at < 20000; at += 1) {
  using big = new Big(at);
  const other = [at, at, at].map((n) => ({ n }));
  total += other.length + big.data[0]!;
}
log.push(String(total)); done("collector");

async function later(way: string): Promise<string> {
  await using a = new Later("a");
  using b = new Lock("b");
  await using c = new Lock("c");
  await null;
  log.push("body");
  if (way === "throw") throw new Error("body " + a.name + b.name + c.name);
  return "ok";
}
async function brokenLater(sync: boolean): Promise<void> {
  await using a = new BrokenLater("a");
  await using b = sync ? new Broken("b") : new BrokenLater("b");
  throw new Error("body" + a.name + b.name);
}
/** How many turns of the queue each thing takes. */
async function turns(name: string, run: () => Promise<void>): Promise<void> {
  const clock = async (): Promise<void> => { for (let i = 0; i < 7; i += 1) { await null; log.push(String(i)); } };
  const going = run().then(() => { log.push("end"); }, (e: unknown) => { log.push(text(e)); });
  await Promise.all([going, clock()]);
  done(name);
}
const quiet = (name: string): Disposable => ({ [Symbol.dispose]() { log.push(name); } });
const quietLater = (name: string): AsyncDisposable => ({ async [Symbol.asyncDispose]() { log.push(name); } });
const none = (): AsyncDisposable | Disposable | null => null;
async function main(): Promise<void> {
  log.push(await later("return")); done("await using");
  try { await later("throw"); } catch (e) { log.push(text(e)); }
  done("await using throw");
  for (const sync of [false, true]) { try { await brokenLater(sync); } catch (e) { tell(e); } done("await using broken"); }
  await turns("one null", async () => { { await using a = none(); log.push(String(a)); } log.push("after"); });
  await turns("two nulls", async () => { { await using a = null; await using b = none(); log.push(String(a) + String(b)); } log.push("after"); });
  await turns("null and async", async () => { { await using a = none(); await using b = quietLater("b"); log.push(typeof a + typeof b); } log.push("after"); });
  await turns("sync, null", async () => { { using a = quiet("a"); await using b = none(); log.push(typeof a + typeof b); } log.push("after"); });
  await turns("null, sync", async () => { { await using a = none(); using b = quiet("b"); log.push(typeof a + typeof b); } log.push("after"); });
  await turns("sync by await", async () => { { await using a = quiet("a"); log.push(typeof a); } log.push("after"); });
  await turns("sync by await throws", async () => { { await using a = new Broken("a"); log.push(a.name); } log.push("after"); });
  await turns("loop", async () => { for (await using a of [none(), quiet("a"), quietLater("b")]) log.push(typeof a); log.push("after"); });
  async function* walk(): AsyncGenerator<Later> { await using held = new Later("held"); yield new Later(held.name + 1); yield new Later("never"); }
  for await (await using one of walk()) { log.push(one.name); break; }
  done("async generator");
  { await using a = new Later("a"); await using b = new Later("b"); log.push(a.name + b.name); }
  done("two async");
}
await main();
{ await using top = new Later("top"); log.push(top.name); }
done("top");
process.exitCode = 0;
console.log("USING_DONE");
