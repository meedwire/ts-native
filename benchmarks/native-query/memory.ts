// What stays in the heap after the cleaning: 1,000 queries shown and left, ten times. See README.md.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import "native:string";
import { setTimeout } from "native:timers";
import { MutationObserver, QueryClient, QueryObserver } from "@meedwire/native-query";

const live = foreign.lib("c").fn<() => usize>("ntsc_gc_live_bytes"), collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const client = new QueryClient({ defaultOptions: { queries: { gcTime: 20 }, mutations: { gcTime: 20 } } });
const wait = (time: number): Promise<void> => new Promise<void>((resolve) => { setTimeout(resolve, time); });
const bytes = (): number => { collect(); return live(); };

async function turn(round: number): Promise<number> {
  const stops: (() => void)[] = [];
  for (let id = 0; id < 1000; id++) {
    const observer = new QueryObserver(client, { queryKey: ["products", round, id], queryFn: async () => ({ id, name: `product ${round} ${id}`, tags: ["a", "b"] }) });
    stops.push(observer.subscribe(() => {}));
  }
  for (let id = 0; id < 100; id++) {
    const saving = new MutationObserver(client, { mutationFn: async (value: number) => value });
    stops.push(saving.subscribe(() => {}));
    await saving.mutate(id);
  }
  await wait(5);
  const full = bytes();
  for (const stop of stops) stop();
  // The screens let go of their observers too: a list still in reach would keep the data of the last round.
  stops.length = 0;
  return full;
}

await wait(1);
const start = bytes();
let first = 0, last = 0, full = 0;
for (let round = 0; round < 10; round++) {
  full = await turn(round);
  await wait(60);
  last = bytes();
  if (round === 0) first = last;
}
console.log(`before the first query ${start} bytes`);
console.log(`with 1,000 queries on screen ${full} bytes`);
console.log(`left ${client.getQueryCache().getAll().length} queries, ${client.getMutationCache().getAll().length} mutations`);
console.log(`after the first cleaning ${first} bytes, after the tenth ${last}`);
