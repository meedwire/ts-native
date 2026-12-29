// What the cache costs, by operation. The same file runs on the @tanstack/query-core of npm in Node: see README.md.
import { console } from "native:console";
import { Date } from "native:date";
import "native:string";
import { MutationObserver, QueryClient, queryOptions, QueryObserver } from "@meedwire/native-query";

interface Product { readonly id: number; readonly name: string; readonly price: number; readonly tags: string[] }
const product = (id: number) => queryOptions({ queryKey: ["products", { id, locale: "pt" }], queryFn: (): Product => ({ id, name: `product ${id}`, price: id * 1.5, tags: ["a", "b"] }), staleTime: Infinity });
const COUNT = 1000;
const client = new QueryClient(), options = Array.from({ length: COUNT }, (_none, id) => product(id));
let kept = 0;

/** The best of many short rounds, so that what else the machine does counts little; each of at least 25 ms, as the clock counts whole ones. */
async function measure(name: string, each: number, unit: "ns" | "us", run: () => void | Promise<unknown>): Promise<void> {
  let best = Infinity;
  for (let round = 0; round < 20; round++) {
    const from = Date.now();
    let turns = 0, spent = 0;
    while (spent < 25) {
      for (let i = 0; i < 1000 / each; i++) await run();
      turns += 1000 / each;
      spent = Date.now() - from;
    }
    best = Math.min(best, spent / turns);
  }
  console.log(`${name}: ${(best * (unit === "ns" ? 1e6 : 1e3) / each).toFixed(unit === "ns" ? 0 : 2)} ${unit}`);
}

await measure("fetch 1,000 queries, each", COUNT, "us", async () => { client.clear(); await Promise.all(options.map((one) => client.fetchQuery(one))); });
await measure("getQueryData", COUNT, "ns", () => { for (const one of options) kept += client.getQueryData(one.queryKey)?.id ?? 0; });
await measure("setQueryData, equal", COUNT, "ns", () => { for (let id = 0; id < COUNT; id++) client.setQueryData(options[id]!.queryKey, { id, name: `product ${id}`, price: id * 1.5, tags: ["a", "b"] }); });
await measure("invalidate 1,000 that nobody shows, each", COUNT, "ns", () => client.invalidateQueries({ queryKey: ["products"] }));
await measure("find one of 1,000 by its whole key", COUNT, "ns", () => { for (const one of options) kept += client.getQueryCache().find({ queryKey: one.queryKey }) === undefined ? 0 : 1; });
await measure("find one of 1,000 by a part of its key", 1, "us", () => { kept += client.getQueryCache().findAll({ queryKey: ["products", { id: 500 }] }).length; });

let told = 0;
const stops = options.map((one) => new QueryObserver(client, one).subscribe(() => { told += 1; }));
await measure("invalidate and ask again 1,000 on screen, each", COUNT, "us", () => client.invalidateQueries({ queryKey: ["products"] }));
for (const stop of stops) stop();
await measure("open and leave a screen of one query", 1, "us", () => { new QueryObserver(client, options[1]!).subscribe(() => {})(); });
const saving = new MutationObserver(client, { mutationFn: (value: number) => value, gcTime: 0 });
await measure("mutate", 1, "us", () => saving.mutate(1));
console.log(kept > 0 && told > 0);
client.clear();
