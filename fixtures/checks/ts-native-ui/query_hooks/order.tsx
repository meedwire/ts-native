// How many times each component runs, and what it shows, with the hooks of queries. `bun run test ts-native-ui-query` runs this file with the real
// @tanstack/react-query and React too: each component shows the same things in the same order, and never runs more here. A component that is given the
// same is in `memo` here, as in react_hooks/order.tsx.
import { Map } from "native:map";
import "native:string";
// First: the original asks at its import if there is a window.
import { openPage, print, settle, type Page } from "./page.tsx";
import { memo, useEffect, useState, type ReactNode } from "react";
import {
  focusManager, keepPreviousData, notifyManager, QueryClient, QueryClientProvider, queryOptions, timeoutManager, useInfiniteQuery, useIsFetching, useIsMutating, useMutation, useQueries, useQuery, useQueryClient,
} from "@tanstack/react-query";

let said: string[] = [];
function say(word: string): void { said.push(word); }
function step(name: string, page: Page | undefined): void {
  print(`${name}: ${said.join("; ")}${page === undefined ? "" : ` | ${page.texts()}`}`);
  said = [];
}

// Time goes on only when the script says so.
interface Alarm { at: number; every: number; run: () => void }
const alarms = new Map<number, Alarm>();
let clock = 0, lastAlarm = 0;
function alarm(run: () => void, after: number, every: number): number { lastAlarm += 1; alarms.set(lastAlarm, { at: clock + after, every, run }); return lastAlarm; }
timeoutManager.setTimeoutProvider({
  setTimeout: (run: () => void, after: number) => alarm(run, after, 0), setInterval: (run: () => void, every: number) => alarm(run, every, every),
  clearTimeout: (id: number | undefined) => { if (id !== undefined) alarms.delete(id); }, clearInterval: (id: number | undefined) => { if (id !== undefined) alarms.delete(id); },
});
notifyManager.setScheduler((run) => run());
function pass(time: number): void {
  const end = clock + time;
  for (;;) {
    let next: Alarm | undefined = undefined, id = 0;
    for (const [one, about] of alarms) if (about.at <= end && (next === undefined || about.at < next.at)) { next = about; id = one; }
    if (next === undefined) break;
    clock = next.at;
    if (next.every > 0) next.at += next.every; else alarms.delete(id);
    next.run();
  }
  clock = end;
}

// A server that answers when the script says so.
interface Ask { readonly what: string; readonly give: (value: string) => void; readonly fail: (error: Error) => void }
let asks: Ask[] = [];
function ask(what: string): Promise<string> { say(`ask(${what})`); return new Promise<string>((give, fail) => { asks.push({ what, give, fail }); }); }
async function answer(page: Page, value: string): Promise<void> { await page.change(() => { const waiting = asks; asks = []; for (const one of waiting) one.give(value); }); }
async function refuse(page: Page, message: string): Promise<void> { await page.change(() => { const waiting = asks; asks = []; for (const one of waiting) one.fail(new Error(message)); }); }

function newClient(): QueryClient { return new QueryClient({ defaultOptions: { queries: { retry: false } } }); }
function open(client: QueryClient, app: () => ReactNode): Promise<Page> { return openPage(() => <QueryClientProvider client={client}>{app()}</QueryClientProvider>); }

// One request for all, and only who reads what changed runs again.
const word = (id: number) => queryOptions({ queryKey: ["word", id], queryFn: () => ask(`word${id}`) });
const Data = memo(function Data() { const { data } = useQuery(word(1)); say(`data(${data ?? "-"})`); return <p>{data ?? "-"}</p>; });
const Busy = memo(function Busy() { const query = useQuery(word(1)); say(`busy(${query.isFetching})`); return <p>{query.isFetching ? "busy" : "calm"}</p>; });
const Size = memo(function Size() { const { data } = useQuery({ ...word(1), select: (text: string) => text.length }); say(`size(${data ?? "-"})`); return <p>{data ?? "-"}</p>; });
const All = memo(function All() { const count = useIsFetching(); say(`all(${count})`); return <p>{count}</p>; });
async function shared(): Promise<void> {
  const client = newClient(), page = await open(client, () => <><Data /><Busy /><Size /><All /></>);
  step("shared mount", page);
  await answer(page, "one");
  step("shared answer", page);
  await page.change(() => { client.invalidateQueries({ queryKey: ["word"] }); });
  step("shared invalidate", page);
  await answer(page, "one");
  step("shared same answer", page);
  await page.change(() => { client.invalidateQueries({ queryKey: ["word"] }); });
  await answer(page, "two");
  step("shared same size", page);
  await page.change(() => { client.setQueryData(word(1).queryKey, "three"); });
  step("shared written", page);
  await page.close();
  step("shared close", undefined);
  print(`observers left ${client.getQueryCache().getAll().filter((query) => query.getObserversCount() > 0).length}`);
}

// Another key, what fails, what is off.
function Pages() {
  const [id, setId] = useState(1), query = useQuery({ ...word(id), placeholderData: keepPreviousData });
  const text = query.isPending ? "pending" : query.isError ? `error ${query.error.message}` : `${query.data}${query.isPlaceholderData ? " old" : ""}`;
  say(`pages(${id}:${text})`);
  return <div><button id="next" onClick={() => setId(id + 1)}>next</button><button id="back" onClick={() => setId(id - 1)}>back</button><button id="again" onClick={() => { query.refetch(); }}>again</button><p>{text}</p></div>;
}
async function keys(): Promise<void> {
  const page = await open(newClient(), () => <Pages />);
  await answer(page, "first");
  step("keys first", page);
  await page.click("next");
  step("keys next", page);
  await answer(page, "second");
  step("keys second", page);
  await page.click("back");
  step("keys back", page);
  await answer(page, "first");
  await page.click("next");
  await answer(page, "second");
  await page.click("next");
  said = [];
  await refuse(page, "no");
  step("keys fails", page);
  await page.click("again");
  step("keys again", page);
  await answer(page, "third");
  step("keys third", page);
  await page.close();
}
function Switches() {
  const [on, setOn] = useState(false), [follows, setFollows] = useState(true), client = useQueryClient();
  const { data, status, fetchStatus } = useQuery({ ...word(7), enabled: on, subscribed: follows });
  say(`switches(${status}:${fetchStatus}:${data ?? "-"})`);
  return (
    <div>
      <button id="on" onClick={() => setOn(!on)}>on</button><button id="follow" onClick={() => setFollows(!follows)}>follow</button>
      <button id="write" onClick={() => { client.setQueryData(word(7).queryKey, "written"); }}>write</button><p>{`${status} ${data ?? "-"}`}</p>
    </div>
  );
}
async function switches(): Promise<void> {
  const page = await open(newClient(), () => <Switches />);
  step("switches off", page);
  await page.click("on");
  step("switches on", page);
  await answer(page, "seven");
  step("switches answer", page);
  await page.click("follow");
  step("switches leaves", page);
  await page.click("write");
  step("switches written", page);
  await page.click("follow");
  step("switches back", page);
  await page.close();
}

// Mutations: the order of what is told, what is undone, and who runs.
const list = queryOptions({ queryKey: ["list"], queryFn: () => ask("list"), staleTime: Infinity });
const List = memo(function List() { const { data } = useQuery(list); say(`list(${data ?? "-"})`); return <p>{data ?? "-"}</p>; });
const Saving = memo(function Saving() { const count = useIsMutating(); say(`saving(${count})`); return <p>{count}</p>; });
function Adds() {
  const client = useQueryClient();
  const add = useMutation({
    mutationFn: (item: string) => ask(`add ${item}`),
    onMutate: async (item) => {
      say("onMutate");
      await client.cancelQueries({ queryKey: ["list"] });
      const before = client.getQueryData(list.queryKey);
      client.setQueryData(list.queryKey, (old) => `${old ?? ""}+${item}`);
      return { before };
    },
    onError: (error, item, undo) => { say(`onError(${error.message}:${item})`); if (undo?.before !== undefined) client.setQueryData(list.queryKey, undo.before); },
    onSuccess: (id, item) => { say(`onSuccess(${id}:${item})`); },
    onSettled: () => { say("onSettled"); },
  });
  const text = add.isPending ? `pending ${add.variables}` : add.isSuccess ? `done ${add.data}` : add.isError ? `failed ${add.error.message}` : "idle";
  say(`adds(${text})`);
  return (
    <div>
      <button id="add" onClick={() => add.mutate("b", { onSuccess: () => { say("own onSuccess"); }, onSettled: () => { say("own onSettled"); } })}>add</button>
      <button id="wait" onClick={() => { add.mutateAsync("c").then((id) => { say(`then ${id}`); }, (error: Error) => { say(`catch ${error.message}`); }); }}>wait</button>
      <button id="reset" onClick={() => add.reset()}>reset</button><p>{text}</p>
    </div>
  );
}
async function mutations(): Promise<void> {
  const page = await open(newClient(), () => <><List /><Adds /><Saving /></>);
  await answer(page, "a");
  step("mutations ready", page);
  await page.click("add");
  step("mutations sent", page);
  await answer(page, "9");
  step("mutations done", page);
  await page.click("wait");
  await refuse(page, "full");
  step("mutations undone", page);
  await page.click("reset");
  step("mutations reset", page);
  await page.click("add");
  said = [];
  await page.close();
  for (const one of asks) one.give("10");
  asks = [];
  await settle();
  step("mutations after close", undefined);
}

// Pages, and many at once.
function Feed() {
  const feed = useInfiniteQuery({ queryKey: ["feed"], initialPageParam: 1, queryFn: ({ pageParam }) => ask(`feed${pageParam}`), getNextPageParam: (_last: string, all: string[]) => (all.length < 2 ? all.length + 1 : undefined) });
  const text = `${feed.data?.pages.join(",") ?? "-"} ${feed.hasNextPage ? "more" : "end"} ${feed.isFetchingNextPage ? "busy" : "calm"}`;
  say(`feed(${text})`);
  return <div><button id="more" onClick={() => { feed.fetchNextPage(); }}>more</button><p>{text}</p></div>;
}
async function pages(): Promise<void> {
  const page = await open(newClient(), () => <Feed />);
  step("feed mount", page);
  await answer(page, "p1");
  step("feed first", page);
  await page.click("more");
  step("feed asks", page);
  await answer(page, "p2");
  step("feed second", page);
  await page.close();
}
function Many() {
  const [ids, setIds] = useState([1, 2]), results = useQueries({ queries: ids.map((id) => word(id)) });
  const text = results.map((result) => result.data ?? "-").join(",");
  say(`many(${text})`);
  return <div><button id="grow" onClick={() => setIds([2, 3, 1])}>grow</button><p>{text}</p></div>;
}
const both = [word(1), word(2)];
const Ready = memo(function Ready() { const count = useQueries({ queries: both, combine: (results) => results.filter((result) => result.isSuccess).length }); say(`ready(${count})`); return <p>{count}</p>; });
async function many(): Promise<void> {
  const client = newClient(), page = await open(client, () => <><Many /><Ready /></>);
  step("many mount", page);
  await answer(page, "x");
  step("many answer", page);
  await page.click("grow");
  step("many grow", page);
  await answer(page, "y");
  step("many again", page);
  await page.change(() => { client.setQueryData(word(2).queryKey, "z"); });
  step("many one written", page);
  await page.close();
}

// What asks by itself: the app coming back, and an interval.
function Clock() {
  const [every, setEvery] = useState<number | false>(1000), { data } = useQuery({ queryKey: ["time"], queryFn: () => ask("time"), refetchInterval: every });
  useEffect(() => { say("shown"); }, [data]);
  say(`clock(${data ?? "-"})`);
  return <div><button id="stop" onClick={() => setEvery(false)}>stop</button><p>{data ?? "-"}</p></div>;
}
async function itself(): Promise<void> {
  const page = await open(newClient(), () => <Clock />);
  await answer(page, "t0");
  step("itself first", page);
  await page.change(() => pass(1000));
  await answer(page, "t1");
  step("itself interval", page);
  await page.change(() => focusManager.setFocused(false));
  await page.change(() => pass(3000));
  step("itself hidden", page);
  await page.change(() => focusManager.setFocused(true));
  await answer(page, "t2");
  step("itself back", page);
  await page.click("stop");
  await page.change(() => pass(5000));
  step("itself stopped", page);
  await page.close();
  await page.change(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
  step("itself close", undefined);
}

await shared();
await keys();
await switches();
await mutations();
await pages();
await many();
await itself();
print("QUERY_HOOKS_DONE");
