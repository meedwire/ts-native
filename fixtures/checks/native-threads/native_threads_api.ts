// background(), parallel() and worker(): results, what a task takes, errors, and works at the same time.
import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { JSON } from "native:json";
import { mem } from "native:mem";
import "native:string";
import { background, parallel, worker } from "native:threads";

const LIMITS = { low: 2, high: 10 } as const;
const NAMES: readonly string[] = ["a", "b", "c"];
const NEXT_NAME = NAMES.length + LIMITS.low;
const twice = (n: number): number => n * 2;
let offset = 1;

class Counter {
  private total = 0;
  constructor(private readonly step: number) {}
  add(times: number): number { this.total += this.step * times; return this.total; }
}

interface Item { id: number; name: string; tags: string[]; extra?: { deep: number | null } }

function describe(item: Item, index: number): string {
  return index + item.name.toUpperCase() + ":" + item.tags.map((tag) => tag + LIMITS.high).join("|") + ":" + (item.extra?.deep ?? "none");
}

const system = foreign.lib("c");
const calloc = system.fn<(count: usize, bytes: usize) => ptr>("calloc");
const usleep = system.fn<(micros: usize) => void>("usleep");

/** Each task says it arrived and waits for the others: only tasks that run at the same time get out. */
async function meet(count: number): Promise<string> {
  const places = mem.addr(calloc(count, 8));
  const tasks: Promise<number>[] = [];
  for (let own = 0; own < count; own += 1) {
    tasks.push(background(() => {
      mem.writeUsize(places, own * 8, 1);
      for (let tries = 0; tries < 20000; tries += 1) {
        let here = 0;
        for (let at = 0; at < count; at += 1) here += mem.readUsize(places, at * 8);
        if (here === count) return 1;
        usleep(1000);
      }
      return 0;
    }));
  }
  let met = 0;
  for (const one of await Promise.all(tasks)) met += one;
  return met + " of " + count;
}

async function failureOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "no error";
  } catch (error) {
    if (error instanceof RangeError) return "RangeError: " + error.message;
    if (error instanceof Error) return error.name + ": " + error.message;
    return typeof error === "object" && error !== null && "code" in error ? "code " + String(error.code) : "value";
  }
}

async function main(): Promise<void> {
  const items: Item[] = [
    { id: 1, name: "one", tags: ["x", "y"] },
    { id: 2, name: "two", tags: [], extra: { deep: 3.25 } },
    { id: 3, name: "três", tags: ["é"], extra: { deep: null } },
  ];
  console.log("function", (await parallel(items, describe)).join(" "));
  console.log("index", (await parallel(items, (item, index) => NAMES[index]! + item.id * 1.5 + NEXT_NAME)).join(" "));
  console.log("empty", (await parallel([], describe)).length);
  console.log("fewer", (await parallel([1, 2, 3, 4, 5, 6, 7], twice, { threads: 2 })).join(","));

  // The program's object stays as it was: the task has a copy, and the answer is another copy.
  const back = await background(() => items.map((item) => ({ ...item, id: item.id + 100 })));
  console.log("copy", JSON.stringify(back[2]), items[2]!.id, items.length);
  const same = { name: "shared" };
  const pair = await background(() => [same, same]);
  pair[0]!.name = "changed";
  console.log("graph", pair[1]!.name, same.name);
  offset += 1;
  console.log("variable", await background(() => offset * LIMITS.high));
  console.log("class", await background(() => { const counter = new Counter(3); counter.add(2); return counter.add(1); }));
  console.log("kinds", JSON.stringify(await background(() => ({ yes: true, no: null, big: 1e300, small: -7, text: "", list: [0.5, "é"] }))));
  console.log("nothing", (await background(() => { offsetless(); })) === undefined);

  console.log(await failureOf(() => background(() => { throw new RangeError("too big: " + items.length); })));
  console.log(await failureOf(() => background(() => { throw { code: 7 }; })));
  console.log(await failureOf(() => parallel(items, (item) => { if (item.id === 2) throw new Error("item " + item.id); return item.id; })));
  console.log(await failureOf(() => parallel(items, twiceId, { threads: 0 })));

  const words = worker(() => {
    const seen: string[] = [];
    return (word: string) => { if (word === "bad") throw new Error("bad word"); seen.push(word); return seen.join("+"); };
  });
  const sent = [words.send("a"), words.send("b")];
  console.log("worker", await failureOf(() => words.send("bad")), await words.send("c"), (await Promise.all(sent)).join(" "));
  words.close();
  console.log("closed", await failureOf(() => words.send("d")));
  const other = worker(() => { let total = 0; return (by: number) => { total += by; return total; }; });
  void other.send(5);
  console.log("another", await other.send(6));
  other.close();
  const broken = worker(() => { if (offset > 1) throw new Error("no setup"); return (n: number) => n; });
  console.log("setup", await failureOf(() => broken.send(1)));
  broken.close();

  console.log("together", await meet(2));
  console.log("NATIVE_THREADS_API_DONE");
}

function offsetless(): void {}
function twiceId(item: Item): number { return twice(item.id); }

main().then(() => {}, (error: unknown) => { console.log("failed", error instanceof Error ? error.message : "?"); });
