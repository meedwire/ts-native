import { console } from "native:console";

// The receiver of a method call is evaluated once, whatever awaits in it, in the key or in the arguments.
const log: string[] = [];

class Reply {
  readonly n: number;
  constructor(n: number) { this.n = n; }
  async twice(): Promise<number> { return this.n * 2; }
  plain(): number { return this.n; }
  add(a: number, b: number): number { return this.n + a + b; }
  self(): Reply { log.push("self" + this.n); return this; }
  get next(): Reply { log.push("next" + this.n); return new Reply(this.n + 1); }
}

class Louder extends Reply {
  override add(a: number, b: number): number { return super.add(a, b) * 10; }
  async plainLater(): Promise<number> { return super.add(3, 4) + await super.twice(); }
  async inArrow(): Promise<number> { const run = async (n: number): Promise<number> => super.add(n, await value(n)); return await run(5); }
  async later(): Promise<number> { return super.add(await value(1), await value(2)); }
}

interface Shelf { items: number[]; pick: (n: number) => number }

async function get(n: number): Promise<Reply> { log.push("get" + n); return new Reply(n); }
async function value(n: number): Promise<number> { log.push("v" + n); return n; }
async function maybe(n: number): Promise<Reply | null> { log.push("maybe" + n); return n > 0 ? new Reply(n) : null; }
async function shelf(): Promise<Shelf> { log.push("shelf"); return { items: [3, 1, 2], pick: (n: number): number => n + 100 }; }
function make(n: number): Reply { log.push("make" + n); return new Reply(n); }
function some(n: number): Reply | null { log.push("some" + n); return n > 0 ? new Reply(n) : null; }
function same(n: number): number { return n; }

function show(name: string, value: number | string | undefined): void {
  console.log(name + " " + value + " [" + log.join(",") + "]");
  log.length = 0;
}

async function main(): Promise<void> {
  show("method", (await get(1)).plain());
  show("await method", await (await get(2)).twice());
  show("argument", same(await (await get(3)).twice()));
  show("chain", (await get(4)).self().self().plain());
  show("getter", (await get(5)).next.plain());
  show("await in arguments", make(6).add(await value(1), await value(2)));
  show("await in both", (await get(7)).add(await value(1), await value(2)));
  show("optional", (await maybe(8))?.plain());
  show("optional null", (await maybe(0))?.plain());
  show("optional, twice", (await maybe(1))?.self()?.plain());
  show("optional await", await (await maybe(1))?.twice());
  show("optional in parentheses", (some(1))?.plain());
  show("optional asserted", (some(2) as Reply | undefined)?.next.plain());
  show("optional asserted null", (some(0)!)?.plain());
  show("optional call", (await shelf()).pick?.(await value(5)));
  show("then", await (await get(9)).twice().then((n) => get(n)).then((reply) => reply.plain()));
  show("array method", (await shelf()).items.map((n) => n * 2).join("+"));
  show("function in a field", (await shelf()).pick(await value(5)));
  show("computed", (await shelf()).items[await value(1)]);
  show("super", new Louder(1).add(1, 1) + await new Louder(2).later());
  show("super in async", await new Louder(2).plainLater());
  show("super in an async arrow", await new Louder(2).inArrow());
  const reply = await get(10);
  show("local", reply.add(await value(3), reply.plain()));
  let total = 0;
  for (let i = 0; i < 3; i += 1) total += await (await get(i)).twice();
  show("loop", total);
  if ((await (await get(11)).twice()) === 22 && (await get(12)).plain() === 12) show("condition", "yes");
  const { n } = (await get(13)).self();
  show("destructured", n);
  show("template", `${(await get(14)).plain()}-${await (await get(15)).twice()}`);
}

main().catch((error: unknown) => { console.log("failed " + error); });
