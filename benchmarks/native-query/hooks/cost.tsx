// What a component with `useQuery` costs beside the same one with `useState`, and what stays after 1,000 of them leave. See ../README.md.
import { console } from "native:console";
import { Date } from "native:date";
import { foreign, type usize } from "native:ffi";
import "native:string";
import { Set } from "native:set";
import { setTimeout } from "native:timers";
import { notifyManager, QueryClient, QueryClientProvider, queryOptions, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";

const COUNT = 1000, ids = Array.from({ length: COUNT }, (_none, id) => id), sheet = parse("p { height: 20px; }");
const live = foreign.lib("c").fn<() => usize>("ntsc_gc_live_bytes"), collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const client = new QueryClient({ defaultOptions: { queries: { gcTime: 5, staleTime: Infinity } } });
let runs = 0;
// Told at once, so that the frame that is measured has it.
notifyManager.setScheduler((run) => run());
function Plain(props: { id: number }) { const [value] = useState(props.id); runs += 1; return <p>{value}</p>; }
let kept = 0;
const heard = new Set<() => void>(), hear = (changed: () => void) => { heard.add(changed); return () => { heard.delete(changed); }; };
function Store(_props: { id: number }) { const value = useSyncExternalStore(hear, () => kept); runs += 1; return <p>{value}</p>; }
function Own(props: { id: number }) { const { data } = useQuery({ queryKey: ["own", props.id], queryFn: () => props.id, initialData: props.id }); runs += 1; return <p>{data}</p>; }
const one = queryOptions({ queryKey: ["shared"], queryFn: () => 0, initialData: 0 });
function Shared(_props: { id: number }) { const { data } = useQuery(one); runs += 1; return <p>{data}</p>; }
const Alone = (props: { id: number }) => <p>{props.id}</p>;

async function open(name: string, make: (id: number) => ReactNode, change?: () => void): Promise<void> {
  let first = Infinity, again = Infinity;
  for (let round = 0; round < 8; round++) {
    const from = Date.now(), page = new ScenePage(<QueryClientProvider client={client}><div>{ids.map(make)}</div></QueryClientProvider>, sheet, 400, 800, 1, {});
    page.frames();
    first = Math.min(first, Date.now() - from);
    if (change !== undefined) {
      const then = Date.now();
      change();
      page.frames();
      again = Math.min(again, Date.now() - then);
    }
    page.close();
    // What the components undo runs with the next frame.
    page.frames();
    await new Promise<void>((resolve) => { setTimeout(resolve, 30); });
  }
  console.log(`${name}: open ${first} us each${change === undefined ? "" : `, all changed ${again} us each`}`);
}
await open("warm up", (id) => <Alone key={id} id={id} />);
collect();
const start = live();
await open("without hooks", (id) => <Alone key={id} id={id} />);
await open("useState", (id) => <Plain key={id} id={id} />);
await open("useSyncExternalStore, one store", (id) => <Store key={id} id={id} />, () => { kept += 1; for (const one of heard) one(); });
await open("useQuery, 1,000 queries", (id) => <Own key={id} id={id} />);
let turn = 0;
await open("useQuery, one query", (id) => <Shared key={id} id={id} />, () => { turn += 1; client.setQueryData(one.queryKey, turn); });
collect();
console.log(`left ${client.getQueryCache().getAll().length} queries, ${live() - start} bytes; ran ${runs} times`);
