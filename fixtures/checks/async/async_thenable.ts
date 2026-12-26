// An object with its own `then` is waited for: await, return, resolve, then, and a `then` that fails or answers twice (KNOWN_ISSUES §443).
import "native:string";
import { console } from "native:console";
class Later<T> implements PromiseLike<T> {
  private readonly value: T;
  constructor(value: T) { this.value = value; }
  then<R = T, F = never>(done?: ((value: T) => R | PromiseLike<R>) | null, failed?: ((reason: unknown) => F | PromiseLike<F>) | null): Promise<R | F> {
    return Promise.resolve(this.value).then(done, failed);
  }
}
class Broken {
  readonly how: string;
  constructor(how: string) { this.how = how; }
  then(done: (value: number) => void, failed: (reason: Error) => void): void {
    if (this.how === "reject") failed(new Error("recusou"));
    if (this.how === "throw") throw new Error("lançou");
    done(1); done(2); failed(new Error("tarde demais"));
  }
}
class Plain { then = 3; name = "sem função"; }
interface Row { id: number; then: (done: (value: string) => void) => void }
async function given(): Promise<number> { return new Later(7); }
async function same<T>(value: T): Promise<Awaited<T>> { return await value; }
async function main(): Promise<void> {
  console.log(await new Later(4), (await new Later("texto")).length, await given());
  console.log(await new Later(new Later(5)));
  const row: Row = { id: 1, then: (done) => done("da linha") };
  console.log(await row, row.id);
  console.log(await same(new Later(8)), await same(9), (await new Plain()).name);
  for (const how of ["reject", "throw", "ok"]) {
    try { console.log(await new Broken(how)); } catch (error) { console.log(how, error instanceof Error ? error.message : ""); }
  }
  console.log(await Promise.resolve(new Later(10)), await new Promise<number>((resolve) => resolve(new Later(11))));
  console.log((await Promise.all([new Later(1), 2, Promise.resolve(3)])).join());
  console.log(await Promise.resolve(1).then(() => new Later(12)));
}
const order: string[] = [];
async function first(): Promise<void> { await new Later(0); order.push("objeto"); }
async function second(): Promise<void> { for (const step of ["a", "b", "c", "d", "e"]) { await null; order.push(step); } }
async function run(): Promise<void> { await Promise.all([first(), second()]); console.log(order.join()); await main(); }
void run();
