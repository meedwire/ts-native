// The expected lines are what @tanstack/query-core 5.103.1 of npm prints for this same program in Node 22, with the clock below. How to run it there: packages/native-query/README.md.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";
import { setTimeout as laterForReal } from "native:timers";
import {
  focusManager, hashKey, InfiniteQueryObserver, isCancelledError, keepPreviousData, MutationCache, MutationObserver, notifyManager, onlineManager, partialMatchKey, QueriesObserver, QueryCache,
  QueryClient, queryOptions, QueryObserver, replaceEqualDeep, skipToken, timeoutManager, type QueryObserverResult,
} from "@meedwire/native-query";

// ---- a clock that only moves when told to
interface Alarm { at: number; readonly every: number; readonly run: () => void }
class Clock {
  now = 1_000_000;
  #last = 0;
  readonly alarms = new Map<number, Alarm>();
  readonly #add = (run: () => void, delay: number, every: number): number => {
    this.#last += 1;
    this.alarms.set(this.#last, { at: this.now + delay, every, run });
    return this.#last;
  };
  readonly provider = {
    setTimeout: (run: () => void, delay: number): number => this.#add(run, delay, 0),
    clearTimeout: (id: number): void => { this.alarms.delete(id); },
    setInterval: (run: () => void, delay: number): number => this.#add(run, delay, delay),
    clearInterval: (id: number): void => { this.alarms.delete(id); },
    now: (): number => this.now,
  };
  async advance(time: number): Promise<void> {
    const end = this.now + time;
    for (;;) {
      await settle();
      let next = 0, at = end;
      for (const [id, alarm] of this.alarms) if (alarm.at < at || (alarm.at === at && next === 0)) { next = id; at = alarm.at; }
      const alarm = this.alarms.get(next);
      if (alarm === undefined) break;
      this.now = alarm.at;
      if (alarm.every > 0) alarm.at += alarm.every;
      else this.alarms.delete(next);
      alarm.run();
    }
    this.now = end;
    await settle();
  }
}
/** Lets every promise that can go on do so. */
const settle = (): Promise<void> => new Promise<void>((resolve) => { laterForReal(resolve, 0); });
const clock = new Clock();
timeoutManager.setTimeoutProvider(clock.provider);
notifyManager.setScheduler((callback) => { clock.provider.setTimeout(callback, 0); });

// ---- what a scene says
let began = 0;
const json = (value: unknown): string => hashKey([value]).slice(1, -1);
const say = (text: string): void => console.log(`${clock.now - began} ${text}`);
const scene = (name: string): void => { began = clock.now; console.log(`# ${name}`); };
const answer = <T>(delay: number, value: T): Promise<T> => new Promise<T>((resolve) => { clock.provider.setTimeout(() => resolve(value), delay); });
const refusal = <T>(delay: number, text: string): Promise<T> => new Promise<T>((_resolve, reject) => { clock.provider.setTimeout(() => reject(new Error(text)), delay); });
const textOf = (thrown: unknown): string => (isCancelledError(thrown) ? `cancelled revert=${thrown.revert === true} silent=${thrown.silent === true}` : thrown instanceof Error ? thrown.message : "?");
const told = <T>(name: string, promise: Promise<T>): void => { promise.then((value) => say(`${name} -> ${json(value ?? null)}`), (thrown: unknown) => say(`${name} -x ${textOf(thrown)}`)); };

const show = <T>(r: QueryObserverResult<T>, data: string): string => {
  const marks = [r.isPending ? "pending" : "", r.isSuccess ? "success" : "", r.isError ? "error" : "", r.isLoading ? "loading" : "", r.isFetching ? "fetching" : "", r.isRefetching ? "refetching" : "",
    r.isPaused ? "paused" : "", r.isLoadingError ? "loadingError" : "", r.isRefetchError ? "refetchError" : "", r.isFetched ? "fetched" : "", r.isFetchedAfterMount ? "afterMount" : "",
    r.isPlaceholderData ? "placeholder" : "", r.isStale ? "stale" : "", r.isEnabled ? "" : "off"].filter((mark) => mark !== "").join("+");
  const at = (time: number): string => (time === 0 ? "-" : `${time - began}`);
  return `${r.status}/${r.fetchStatus} ${data} at=${at(r.dataUpdatedAt)} err=${r.error?.message ?? "-"}#${r.errorUpdateCount}@${at(r.errorUpdatedAt)} fail=${r.failureCount}:${r.failureReason?.message ?? "-"} ${marks}`;
};
/** The client of a scene, with its events told. */
const start = (events = true): QueryClient => {
  const queryCache = new QueryCache({
    onSuccess: (data, query) => say(`cache.onSuccess ${query.queryHash} ${json(data ?? null)}`),
    onError: (error, query) => say(`cache.onError ${query.queryHash} ${error.message}`),
    onSettled: (_data, error, query) => say(`cache.onSettled ${query.queryHash} ${error === null ? "-" : error.message}`),
  });
  const mutationCache = new MutationCache({
    onMutate: (variables) => say(`mutations.onMutate ${json(variables ?? null)}`),
    onSuccess: (data) => say(`mutations.onSuccess ${json(data ?? null)}`),
    onError: (error) => say(`mutations.onError ${error.message}`),
    onSettled: (_data, error) => say(`mutations.onSettled ${error === null ? "-" : error.message}`),
  });
  if (events) {
    queryCache.subscribe((event) => {
      // Ours also tells options that are equal to the ones before (KNOWN_ISSUES §621).
      if (event.type !== "observerOptionsUpdated") say(`  . ${event.type}${event.type === "updated" ? `:${event.action.type}` : ""} ${event.query.queryHash}`);
    });
    mutationCache.subscribe((event) => {
      if (event.type !== "observerOptionsUpdated") say(`  . m ${event.type}${event.type === "updated" ? `:${event.action.type}` : ""} ${event.mutation.mutationId} ${event.mutation.state.status}${event.mutation.state.isPaused ? " paused" : ""}`);
    });
  }
  return new QueryClient({ queryCache, mutationCache });
};
const finish = (client: QueryClient): void => {
  // Of a mutation that is cleared, the original forgets the timer (KNOWN_ISSUES §621).
  const some = client.getMutationCache().getAll().length > 0;
  client.clear();
  if (!some) say(`alarms left ${clock.alarms.size}`);
  clock.alarms.clear();
};

interface Todo { readonly id: number; readonly title: string; readonly tags: string[] }
/** A list that a server gives, and how many times it was asked. */
class Server {
  calls = 0;
  todos: Todo[] = [{ id: 1, title: "a", tags: ["x"] }, { id: 2, title: "b", tags: [] }];
  readonly list = (): Promise<Todo[]> => {
    this.calls += 1;
    return answer(10, this.todos.map((todo) => ({ id: todo.id, title: todo.title, tags: todo.tags.slice() })));
  };
}

async function oneObserverAskShow(): Promise<void> {
  scene("one observer: ask, show, get old, leave, be thrown away");
  const client = start(), server = new Server();
  const observer = new QueryObserver(client, { queryKey: ["todos"], queryFn: server.list });
  say(show(observer.getCurrentResult(), "none"));
  const seen: Todo[][] = [];
  const stop = observer.subscribe((result) => { if (result.data !== undefined) seen.push(result.data); say(show(result, json(result.data ?? null))); });
  await clock.advance(20);
  stop();
  await clock.advance(1000);
  server.todos[1] = { id: 2, title: "B", tags: [] };
  const again = observer.subscribe((result) => { if (result.data !== undefined) seen.push(result.data); say(show(result, json(result.data ?? null))); });
  await clock.advance(20);
  const first = seen[0]!, last = seen[seen.length - 1]!;
  say(`same list ${first === last} same first ${first[0] === last[0]} same second ${first[1] === last[1]} same tags ${first[1]!.tags === last[1]!.tags} calls ${server.calls}`);
  told("refetch", observer.refetch().then((result) => result.data?.length));
  await clock.advance(20);
  say(`same list ${seen[seen.length - 1] === last} calls ${server.calls}`);
  again();
  await clock.advance(299_999);
  say(`left ${client.getQueryCache().getAll().length}`);
  await clock.advance(1);
  say(`left ${client.getQueryCache().getAll().length} alarms ${clock.alarms.size}`);
  finish(client);
}
async function threeRepetitionsEachAfter(): Promise<void> {
  scene("three repetitions, each after a longer wait");
  const client = start();
  let calls = 0;
  const observer = new QueryObserver(client, { queryKey: ["bad"], queryFn: (): Promise<number> => { calls += 1; say(`call ${calls}`); return refusal(5, `no ${calls}`); } });
  const stop = observer.subscribe((result) => say(show(result, `${result.data ?? "none"}`)));
  await clock.advance(8000);
  told("refetch", observer.refetch({ throwOnError: true }).then(() => "ok"));
  await clock.advance(8000);
  stop();
  const other = new QueryObserver(client, { queryKey: ["bad"], retryOnMount: false, queryFn: () => 1 });
  other.subscribe((result) => say(show(result, `${result.data ?? "none"}`)))();
  await clock.advance(10);
  say(`calls ${calls}`);
  finish(client);
}
async function retryAndRetrydelayAs(): Promise<void> {
  scene("retry and retryDelay as functions, a number and never");
  const client = start(false);
  let calls = 0;
  const flaky = (good: number) => (): Promise<string> => { calls += 1; return calls < good ? refusal(1, `no ${calls}`) : answer(1, `ok ${calls}`); };
  told("function", client.fetchQuery({ queryKey: ["f"], queryFn: flaky(3), retry: (count, error) => { say(`retry? ${count} ${error.message}`); return count < 5; }, retryDelay: (count, error) => { say(`delay ${count} ${error.message}`); return (count + 1) * 100; } }));
  await clock.advance(1000);
  calls = 0;
  told("number", client.fetchQuery({ queryKey: ["n"], queryFn: flaky(9), retry: 1, retryDelay: 50 }));
  await clock.advance(1000);
  calls = 0;
  told("none", client.fetchQuery({ queryKey: ["z"], queryFn: flaky(9) }));
  await clock.advance(1000);
  told("throws at once", client.fetchQuery({ queryKey: ["t"], queryFn: (): number => { throw new Error("at once"); } }));
  told("no queryFn", client.fetchQuery({ queryKey: ["w"] }));
  await clock.advance(1000);
  say(`calls ${calls}`);
  finish(client);
}
async function oneRequestPerKey(): Promise<void> {
  scene("one request per key, whoever asks");
  const client = start(), server = new Server();
  const options = queryOptions({ queryKey: ["todos", { page: 1, sort: "x" }], queryFn: server.list });
  const one = new QueryObserver(client, options), two = new QueryObserver(client, { queryKey: ["todos", { sort: "x", page: 1 }], queryFn: server.list, select: (list: Todo[]) => list.length });
  const stopOne = one.subscribe((result) => say(`one ${result.status} ${result.data?.length ?? "none"}`));
  const stopTwo = two.subscribe((result) => say(`two ${result.status} ${result.data ?? "none"}`));
  told("fetch", client.fetchQuery(options).then((list) => list.length));
  say(`fetching ${client.isFetching()} observers ${client.getQueryCache().getAll()[0]!.getObserversCount()}`);
  await clock.advance(20);
  told("cancelRefetch false", one.refetch({ cancelRefetch: false }).then(() => "ok"));
  told("cancelRefetch false", two.refetch({ cancelRefetch: false }).then(() => "ok"));
  await clock.advance(20);
  told("refetch", one.refetch().then(() => "ok"));
  await clock.advance(5);
  told("refetch over it", two.refetch().then(() => "ok"));
  await clock.advance(20);
  say(`calls ${server.calls} fetching ${client.isFetching()}`);
  stopOne(); stopTwo();
  finish(client);
}
async function staletime(): Promise<void> {
  scene("staleTime");
  const client = start(false), server = new Server();
  const observer = new QueryObserver(client, { queryKey: ["s"], queryFn: server.list, staleTime: 500 });
  const stop = observer.subscribe((result) => say(show(result, `${result.data?.length ?? "none"}`)));
  await clock.advance(400);
  told("fresh", client.fetchQuery({ queryKey: ["s"], queryFn: server.list, staleTime: 500 }).then(() => `calls ${server.calls}`));
  await clock.advance(200);
  observer.setOptions({ queryKey: ["s"], queryFn: server.list, staleTime: 2000 });
  say(`stale ${observer.getCurrentResult().isStale}`);
  observer.setOptions({ queryKey: ["s"], queryFn: server.list, staleTime: Infinity });
  await client.invalidateQueries({ queryKey: ["s"], refetchType: "none" });
  await clock.advance(1);
  told("invalid", client.fetchQuery({ queryKey: ["s"], queryFn: server.list, staleTime: Infinity }).then(() => `calls ${server.calls}`));
  await clock.advance(20);
  observer.setOptions({ queryKey: ["s"], queryFn: server.list, staleTime: "static", refetchOnMount: "always" });
  const done = client.invalidateQueries();
  await clock.advance(20);
  await done;
  stop();
  observer.subscribe(() => {})();
  observer.setOptions({ queryKey: ["s"], queryFn: server.list, staleTime: (query) => (query.state.dataUpdateCount > 5 ? 0 : 10_000) });
  say(`calls ${server.calls} invalidated ${client.getQueryState(["s"])?.isInvalidated ?? "?"} stale ${observer.getCurrentResult().isStale}`);
  finish(client);
}
async function refetchinterval(): Promise<void> {
  scene("refetchInterval");
  const client = start(false);
  let calls = 0;
  const tick = (): Promise<number> => { calls += 1; say(`call ${calls}`); return answer(5, calls); };
  const observer = new QueryObserver(client, { queryKey: ["i"], queryFn: tick, refetchInterval: 100 });
  let stop = observer.subscribe(() => {});
  await clock.advance(350);
  focusManager.setFocused(false);
  await clock.advance(300);
  observer.setOptions({ queryKey: ["i"], queryFn: tick, refetchInterval: 100, refetchIntervalInBackground: true });
  await clock.advance(300);
  focusManager.setFocused(undefined);
  observer.setOptions({ queryKey: ["i"], queryFn: tick, refetchInterval: (query) => (query.state.dataUpdateCount < 9 ? 40 : false) });
  await clock.advance(500);
  observer.setOptions({ queryKey: ["i"], queryFn: tick, refetchInterval: 100, enabled: false });
  await clock.advance(500);
  observer.setOptions({ queryKey: ["i"], queryFn: tick, refetchInterval: 100 });
  await clock.advance(120);
  stop();
  await clock.advance(500);
  say(`calls ${calls} alarms ${clock.alarms.size}`);
  finish(client);
}
async function focusAndNetwork(): Promise<void> {
  scene("focus and network");
  const client = start(false), server = new Server();
  client.mount(); client.mount(); client.unmount();
  const on = new QueryObserver(client, { queryKey: ["on"], queryFn: server.list }), off = new QueryObserver(client, { queryKey: ["off"], queryFn: server.list, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const always = new QueryObserver(client, { queryKey: ["always"], queryFn: server.list, staleTime: Infinity, refetchOnWindowFocus: "always", refetchOnReconnect: (query) => query.state.dataUpdateCount < 3 });
  const stops = [on.subscribe((r) => say(`on ${r.status}/${r.fetchStatus}`)), off.subscribe((r) => say(`off ${r.status}/${r.fetchStatus}`)), always.subscribe((r) => say(`always ${r.status}/${r.fetchStatus}`))];
  await clock.advance(20);
  say("away and back"); focusManager.setFocused(false); await clock.advance(20); focusManager.setFocused(true); await clock.advance(20);
  say("offline"); onlineManager.setOnline(false);
  told("paused refetch", on.refetch().then((r) => r.fetchStatus));
  told("refetchQueries", client.refetchQueries({ queryKey: ["off"] }).then(() => "does not wait"));
  told("first, offline", client.fetchQuery({ queryKey: ["new"], queryFn: () => 1 }));
  told("always mode", client.fetchQuery({ queryKey: ["mode"], queryFn: () => 2, networkMode: "always" }));
  let calls = 0;
  told("offlineFirst", client.fetchQuery({ queryKey: ["first"], networkMode: "offlineFirst", retry: 3, retryDelay: 10, queryFn: (): Promise<number> => { calls += 1; return calls < 2 ? refusal(1, "no net") : answer(1, calls); } }));
  await clock.advance(100);
  say(`first ${client.getQueryState(["first"])?.fetchStatus ?? "?"} failures ${client.getQueryState(["first"])?.fetchFailureCount ?? "?"}`);
  say("online"); onlineManager.setOnline(true); await clock.advance(100);
  say(`calls ${server.calls}`);
  client.unmount();
  focusManager.setFocused(false); focusManager.setFocused(undefined); await clock.advance(20);
  say(`calls ${server.calls}`);
  for (const stop of stops) stop();
  finish(client);
}
async function aHiddenAppWaits(): Promise<void> {
  scene("a hidden app waits to try again");
  const client = start(false);
  client.mount();
  let calls = 0;
  told("fetch", client.fetchQuery({ queryKey: ["h"], retry: 2, retryDelay: 10, queryFn: (): Promise<number> => { calls += 1; say(`call ${calls}`); return calls < 2 ? refusal(1, "no") : answer(1, calls); } }));
  focusManager.setFocused(false);
  await clock.advance(100);
  say(client.getQueryState(["h"])?.fetchStatus ?? "?");
  focusManager.setFocused(undefined);
  await clock.advance(100);
  client.unmount();
  finish(client);
}
async function cancel(): Promise<void> {
  scene("cancel");
  const client = start();
  let aborted = 0;
  const withSignal = queryOptions({ queryKey: ["signal"], queryFn: ({ signal }): Promise<string> => { signal.addEventListener("abort", () => { aborted += 1; say("aborted"); }); return answer(50, "late"); } });
  const plain = queryOptions({ queryKey: ["plain"], queryFn: () => answer(50, "in the end") });
  new QueryObserver(client, withSignal).subscribe(() => {})();
  new QueryObserver(client, plain).subscribe(() => {})();
  await clock.advance(100);
  say(`aborted ${aborted} signal ${client.getQueryState(withSignal.queryKey)?.status ?? "?"} plain ${client.getQueryData(plain.queryKey) ?? "?"}`);
  told("cancelled", client.fetchQuery(withSignal));
  await clock.advance(10);
  await client.cancelQueries({ queryKey: ["signal"] });
  await clock.advance(1);
  client.setQueryData(withSignal.queryKey, "by hand");
  told("keeps what it had", client.fetchQuery(withSignal));
  await clock.advance(10);
  client.setQueryData(withSignal.queryKey, "by hand, meanwhile");
  told("cancelQueries", client.cancelQueries());
  await clock.advance(100);
  told("no revert", client.fetchQuery(withSignal));
  await clock.advance(10);
  await client.cancelQueries({ queryKey: ["signal"] }, { revert: false });
  await clock.advance(1);
  say(`${client.getQueryState(withSignal.queryKey)?.status ?? "?"} ${client.getQueryState(withSignal.queryKey)?.fetchStatus ?? "?"} ${client.getQueryData(withSignal.queryKey) ?? "?"}`);
  finish(client);
}
async function enabledAndSkiptoken(): Promise<void> {
  scene("enabled and skipToken");
  const client = start(false), server = new Server();
  const observer = new QueryObserver(client, { queryKey: ["e", 1], queryFn: server.list, enabled: false });
  const stop = observer.subscribe((result) => say(show(result, `${result.data?.length ?? "none"}`)));
  await clock.advance(20);
  const none = client.invalidateQueries({ queryKey: ["e"] });
  await clock.advance(20); await none;
  say(`calls ${server.calls}`);
  told("by hand", observer.refetch().then((result) => result.status));
  await clock.advance(20);
  observer.setOptions({ queryKey: ["e", 1], queryFn: server.list, enabled: true });
  await clock.advance(20);
  observer.setOptions({ queryKey: ["e", 2], queryFn: server.list, enabled: (query) => query.queryHash === '["e",1]' });
  await clock.advance(20);
  observer.setOptions({ queryKey: ["e", 3], queryFn: skipToken });
  await clock.advance(20);
  say(`calls ${server.calls} disabled ${client.getQueryCache().getAll().filter((query) => query.isDisabled()).map((query) => query.queryHash).join(" ")}`);
  stop();
  finish(client);
}
async function placeholderdataKeeppreviousdataAndSelect(): Promise<void> {
  scene("placeholderData, keepPreviousData and select");
  const client = start(false);
  let selects = 0;
  const page = (n: number) => queryOptions({ queryKey: ["page", n], queryFn: () => answer(10, { n, rows: [n, n + 1] }), placeholderData: keepPreviousData });
  const observer = new QueryObserver(client, page(1));
  const stop = observer.subscribe((result) => say(show(result, json(result.data ?? null))));
  await clock.advance(20);
  observer.setOptions(page(2));
  await clock.advance(20);
  observer.setOptions(page(1));
  await clock.advance(20);
  stop();
  const count = (value: { n: number; rows: number[] }): string => { selects += 1; return `${value.rows.length} rows of ${value.n}`; };
  const base = { queryKey: ["page", 9], queryFn: () => answer(10, { n: 9, rows: [9] }), select: count, placeholderData: { n: 0, rows: [] } };
  const chosen = new QueryObserver(client, base);
  const stopChosen = chosen.subscribe((result) => say(show(result, result.data ?? "none")));
  await clock.advance(20);
  chosen.setOptions(base); chosen.setOptions(base);
  told("refetch", chosen.refetch().then(() => `selects ${selects}`));
  await clock.advance(20);
  chosen.setOptions({ ...base, select: (value: { n: number; rows: number[] }): string => { if (value.n > 0) throw new Error(`no select ${value.n}`); return "-"; } });
  await clock.advance(20);
  chosen.setOptions(base);
  await clock.advance(20);
  stopChosen();
  say(`selects ${selects}`);
  finish(client);
}
async function initialdata(): Promise<void> {
  scene("initialData");
  const client = start(false), server = new Server();
  const at = clock.now - 100;
  const fresh = new QueryObserver(client, { queryKey: ["fresh"], queryFn: server.list, initialData: [], staleTime: 1000 }), old = new QueryObserver(client, { queryKey: ["old"], queryFn: server.list, initialData: () => [], initialDataUpdatedAt: at, staleTime: 50 });
  const late = new QueryObserver(client, { queryKey: ["late"], queryFn: server.list, enabled: false });
  const stops = [fresh.subscribe((r) => say(`fresh ${show(r, `${r.data?.length ?? "none"}`)}`)), old.subscribe((r) => say(`old ${show(r, `${r.data?.length ?? "none"}`)}`)), late.subscribe((r) => say(`late ${show(r, `${r.data?.length ?? "none"}`)}`))];
  say(show(fresh.getCurrentResult(), "")); say(show(old.getCurrentResult(), ""));
  await clock.advance(20);
  late.setOptions({ queryKey: ["late"], queryFn: server.list, enabled: false, initialData: [] });
  await clock.advance(20);
  told("reset", client.resetQueries({ queryKey: ["fresh"] }).then(() => "ok"));
  await clock.advance(20);
  say(`calls ${server.calls}`);
  for (const stop of stops) stop();
  finish(client);
}
async function writeToTheCache(): Promise<void> {
  scene("write to the cache");
  const client = start(), server = new Server();
  const options = queryOptions({ queryKey: ["w"], queryFn: server.list });
  say(`${client.getQueryData(options.queryKey)?.length ?? "none"} ${client.setQueryData(options.queryKey, (old) => old && [...old])?.length ?? "none"} left ${client.getQueryCache().getAll().length}`);
  client.setQueryData(options.queryKey, [{ id: 7, title: "seven", tags: [] }], { updatedAt: clock.now - 5 });
  const before = client.getQueryData(options.queryKey);
  client.setQueryData(options.queryKey, [{ id: 7, title: "seven", tags: [] }]);
  say(`same ${before === client.getQueryData(options.queryKey)} updates ${client.getQueryState(options.queryKey)?.dataUpdateCount ?? "?"}`);
  client.setQueryData(options.queryKey, (old) => [...(old ?? []), { id: 8, title: "eight", tags: [] }]);
  say(`${client.getQueryData(options.queryKey)?.map((todo) => todo.title).join(",") ?? "none"} kept ${before?.[0] === client.getQueryData(options.queryKey)?.[0]}`);
  say(json(client.getQueriesData({ queryKey: ["w"] }).map(([key]) => key)));
  finish(client);
}
async function keysAndFilters(): Promise<void> {
  scene("keys and filters");
  const client = start(false);
  say([hashKey(["a", { b: 1, a: [{ d: 1, c: null }] }]), hashKey(["a", undefined, null, true, 1.5, "é\"\n"]), hashKey([{ b: undefined }]), hashKey([])].join(" "));
  say([partialMatchKey(["a", 1], ["a"]), partialMatchKey(["a"], ["a", 1]), partialMatchKey(["a", { x: 1, y: { z: 2 } }], ["a", { y: { z: 2 } }]), partialMatchKey(["a", { x: 1 }], ["a", { x: 2 }]), partialMatchKey(["a", 1], ["a", "1"]), partialMatchKey([["a"]], ["a"])].join(" "));
  const keys = [["todos"], ["todos", 1], ["todos", 2, { done: true, by: "x" }], ["users"], ["users", 1]];
  for (const queryKey of keys) await client.prefetchQuery({ queryKey, queryFn: () => queryKey.length });
  const active = new QueryObserver(client, { queryKey: ["todos", 1], queryFn: () => 1, staleTime: Infinity }), stop = active.subscribe(() => {});
  await client.invalidateQueries({ queryKey: ["users"], refetchType: "none" });
  const cache = client.getQueryCache(), list = (name: string, found: { readonly queryHash: string }[]): void => say(`${name}: ${found.map((query) => query.queryHash).join(" ")}`);
  list("all", cache.findAll());
  list("prefix", cache.findAll({ queryKey: ["todos"] }));
  list("exact", cache.findAll({ queryKey: ["todos"], exact: true }));
  list("part of an object", cache.findAll({ queryKey: ["todos", 2, { done: true }] }));
  list("active", cache.findAll({ type: "active" }));
  list("inactive", cache.findAll({ queryKey: ["todos"], type: "inactive" }));
  list("stale", cache.findAll({ stale: true }));
  list("fresh", cache.findAll({ stale: false }));
  list("idle", cache.findAll({ fetchStatus: "idle", queryKey: ["users"] }));
  list("fetching", cache.findAll({ fetchStatus: "fetching" }));
  list("predicate", cache.findAll({ predicate: (query) => query.queryKey.length === 1 }));
  say(`find ${cache.find({ queryKey: ["users"] })?.queryHash ?? "none"} ${cache.find({ queryKey: ["users", 1], exact: false })?.queryHash ?? "none"} ${cache.find({ queryKey: ["nobody"] })?.queryHash ?? "none"}`);
  client.removeQueries({ queryKey: ["todos"], type: "inactive" });
  list("after remove", cache.getAll());
  stop();
  finish(client);
}
async function invalidateRefetchAndReset(): Promise<void> {
  scene("invalidate, refetch and reset");
  const client = start(), calls: string[] = [];
  const ask = (name: string) => () => { calls.push(name); return answer(5, `${name} ${calls.length}`); };
  const shown = new QueryObserver(client, { queryKey: ["k", "shown"], queryFn: ask("shown") }), stop = shown.subscribe((result) => say(`shown ${result.status}/${result.fetchStatus} ${result.data ?? "none"}`));
  told("hidden", client.fetchQuery({ queryKey: ["k", "hidden"], queryFn: ask("hidden") }));
  await clock.advance(10);
  for (const refetchType of ["none", "active", "inactive", "all"] as const) {
    told(`invalidate ${refetchType}`, client.invalidateQueries({ queryKey: ["k"], refetchType }).then(() => calls.join(",")));
    await clock.advance(10);
  }
  told("refetchQueries inactive", client.refetchQueries({ type: "inactive" }).then(() => calls.join(",")));
  await clock.advance(10);
  told("reset", client.resetQueries({ queryKey: ["k"] }).then(() => calls.join(",")));
  await clock.advance(10);
  say(`hidden ${client.getQueryState(["k", "hidden"])?.status ?? "?"}`);
  shown.setOptions({ queryKey: ["k", "shown"], retry: false, queryFn: (): Promise<string> => refusal(5, "broken") });
  told("quiet", client.refetchQueries().then(() => "ok"));
  await clock.advance(10);
  told("loud", client.refetchQueries(undefined, { throwOnError: true }).then(() => "ok"));
  await clock.advance(10);
  say(show(shown.getCurrentResult(), shown.getCurrentResult().data ?? "none"));
  stop();
  finish(client);
}
async function fetchPrefetchEnsureAnd(): Promise<void> {
  scene("fetch, prefetch, ensure and defaults");
  const client = start(false), server = new Server();
  told("ensure", client.ensureQueryData({ queryKey: ["x"], queryFn: server.list }).then((list) => list.length));
  await clock.advance(20);
  told("ensure again", client.ensureQueryData({ queryKey: ["x"], queryFn: server.list }).then(() => `calls ${server.calls}`));
  await clock.advance(20);
  told("ensure and revalidate", client.ensureQueryData({ queryKey: ["x"], queryFn: server.list, revalidateIfStale: true }).then(() => `calls ${server.calls}`));
  await clock.advance(20);
  told("prefetch bad", client.prefetchQuery({ queryKey: ["y"], queryFn: () => refusal<number>(1, "quiet") }).then(() => "ok"));
  await clock.advance(20);
  client.setDefaultOptions({ queries: { staleTime: 1000, retry: 1, retryDelay: 7 } });
  client.setQueryDefaults(["x"], { staleTime: 5 });
  client.setQueryDefaults(["x", "y"], { staleTime: Infinity, gcTime: 50 });
  told("default", client.fetchQuery({ queryKey: ["d"], queryFn: () => { say("asked"); return refusal<number>(1, "twice"); } }));
  await clock.advance(20);
  told("key default", client.fetchQuery({ queryKey: ["x"], queryFn: server.list }).then(() => `calls ${server.calls}`));
  await clock.advance(20);
  told("deeper key", client.fetchQuery({ queryKey: ["x", "y"], queryFn: () => 1 }));
  await clock.advance(20);
  say(`stale ${json(client.getQueryDefaults(["x", "y", "z"]).gcTime ?? null)} left ${client.getQueryCache().getAll().length}`);
  await clock.advance(50);
  say(`left ${client.getQueryCache().getAll().length}`);
  told("gc 0", client.fetchQuery({ queryKey: ["zero"], queryFn: () => 1, gcTime: 0 }));
  await clock.advance(1);
  say(`left ${client.getQueryCache().getAll().length}`);
  finish(client);
}
async function infinite(): Promise<void> {
  scene("infinite");
  const client = start(false);
  const asked: string[] = [];
  let broken = false;
  const options = {
    queryKey: ["pages"], retry: false, initialPageParam: 3,
    queryFn: ({ pageParam, direction }: { readonly pageParam: number; readonly direction: string }): Promise<{ page: number }> => { asked.push(`${pageParam}${direction === "forward" ? ">" : "<"}`); return broken ? refusal(5, `no page ${pageParam}`) : answer(5, { page: pageParam }); },
    getNextPageParam: (last: { page: number }) => (last.page < 5 ? last.page + 1 : undefined), getPreviousPageParam: (first: { page: number }) => (first.page > 2 ? first.page - 1 : null),
  };
  const observer = new InfiniteQueryObserver(client, options);
  const stop = observer.subscribe((r) => say(`${show(r, json(r.data ?? null))} next=${r.hasNextPage}/${r.isFetchingNextPage}/${r.isFetchNextPageError} previous=${r.hasPreviousPage}/${r.isFetchingPreviousPage}/${r.isFetchPreviousPageError}`));
  await clock.advance(10);
  for (let i = 0; i < 3; i++) { told("next", observer.fetchNextPage().then((r) => r.data?.pages.length)); await clock.advance(10); }
  for (let i = 0; i < 2; i++) { told("previous", observer.fetchPreviousPage().then((r) => r.data?.pageParams)); await clock.advance(10); }
  told("refetch", observer.refetch().then((r) => r.data?.pages.length));
  await clock.advance(50);
  say(asked.join(" "));
  broken = true;
  client.removeQueries({ queryKey: ["nobody"] });
  observer.setOptions({ ...options, getNextPageParam: (last: { page: number }) => last.page + 1 });
  told("bad next", observer.fetchNextPage().then((r) => r.status));
  await clock.advance(10);
  broken = false;
  observer.setOptions({ ...options, maxPages: 2, getNextPageParam: (last: { page: number }) => last.page + 1 });
  told("next of two", observer.fetchNextPage().then((r) => r.data?.pageParams));
  await clock.advance(10);
  told("previous of two", observer.fetchPreviousPage().then((r) => r.data?.pageParams));
  await clock.advance(10);
  told("next over next", observer.fetchNextPage({ cancelRefetch: false }).then((r) => r.data?.pageParams));
  told("next over next", observer.fetchNextPage({ cancelRefetch: false }).then((r) => r.data?.pageParams));
  await clock.advance(20);
  told("several", client.fetchInfiniteQuery({ ...options, queryKey: ["several"], pages: 2 }).then((data) => data.pageParams));
  await clock.advance(20);
  stop();
  finish(client);
}
async function severalQueries(): Promise<void> {
  scene("several queries");
  const client = start(false);
  const item = (id: number) => queryOptions({ queryKey: ["item", id], queryFn: () => answer(id * 10, `item ${id}`), staleTime: Infinity });
  const observer = new QueriesObserver(client, [1, 2].map(item));
  const stop = observer.subscribe((results) => say(results.map((r) => `${r.status}:${r.data ?? "-"}`).join(" ")));
  await clock.advance(30);
  observer.setQueries([2, 3, 1].map(item));
  await clock.advance(40);
  observer.setQueries([3].map(item));
  await clock.advance(10);
  say(`${client.getQueryCache().getAll().map((query) => `${query.queryHash}=${query.getObserversCount()}`).join(" ")}`);
  stop();
  let combines = 0;
  const combine = (results: QueryObserverResult<string>[]) => { combines += 1; return { ready: results.filter((r) => !r.isPending).length }; };
  const all = new QueriesObserver(client, [1, 4, 5].map(item), { combine });
  all.setQueries([1, 4, 5].map(item), { combine });
  const stopAll = all.subscribe((results) => say(`told ${results.map((r) => r.status).join(" ")}`));
  await clock.advance(100);
  stopAll();
  finish(client);
}
async function onlyWhatWasRead(): Promise<void> {
  scene("only what was read");
  const client = start(false);
  let n = 0;
  const options = { queryKey: ["r"], queryFn: () => { n += 1; return answer(5, n > 2 ? "same" : `v${n}`); } };
  const observer = new QueryObserver(client, options);
  const stop = observer.subscribe((result) => say(`told ${result.data ?? "none"}`));
  say(`reads ${observer.trackResult(observer.getCurrentResult()).data ?? "none"}`);
  for (let i = 0; i < 4; i++) { await clock.advance(10); told("refetch", observer.refetch().then(() => n)); }
  await clock.advance(10);
  say(`reads too ${observer.trackResult(observer.getCurrentResult()).isFetching}`);
  told("refetch", observer.refetch().then(() => n));
  await clock.advance(10);
  observer.setOptions({ ...options, notifyOnChangeProps: ["error"] });
  told("refetch", observer.refetch().then(() => n));
  await clock.advance(10);
  observer.setOptions({ ...options, notifyOnChangeProps: "all" });
  told("refetch", observer.refetch().then(() => n));
  await clock.advance(10);
  stop();
  finish(client);
}
async function aMutationStepBy(): Promise<void> {
  scene("a mutation, step by step");
  const client = start();
  const observer = new MutationObserver(client, {
    mutationKey: ["add"], mutationFn: (title: string) => answer(10, { id: 1, title }), onMutate: (title: string) => { say(`onMutate ${title}`); return `undo ${title}`; },
    onSuccess: (data, title, undo) => { say(`onSuccess ${data.title} ${title} ${undo ?? "?"}`); return answer(5, 0); }, onError: (error) => say(`onError ${error.message}`),
    onSettled: (data, error, title, undo) => say(`onSettled ${data?.id ?? "none"} ${error?.message ?? "-"} ${title} ${undo ?? "?"}`),
  });
  const tell = (): void => { const r = observer.getCurrentResult(); say(`${r.status} ${r.data?.title ?? "none"} ${r.error?.message ?? "-"} ${r.variables ?? "none"} ${r.context ?? "none"} idle=${r.isIdle} pending=${r.isPending} success=${r.isSuccess} error=${r.isError} paused=${r.isPaused} fail=${r.failureCount}`); };
  tell();
  told("nobody listens", observer.mutate("a", { onSuccess: () => say("not told") }));
  say(`mutating ${client.isMutating()} ${client.isMutating({ mutationKey: ["other"] })}`);
  await clock.advance(30);
  const stop = observer.subscribe(tell);
  told("mutate", observer.mutate("b", { onSuccess: (data) => say(`its onSuccess ${data.title}`), onSettled: () => say("its onSettled") }));
  await clock.advance(30);
  observer.reset();
  await clock.advance(1);
  told("first of two", observer.mutate("c", { onSuccess: () => say("only the last is told") }));
  told("second of two", observer.mutate("d", { onSuccess: () => say("the last is told") }));
  await clock.advance(30);
  stop();
  await clock.advance(300_000);
  say(`left ${client.getMutationCache().getAll().length}`);
  finish(client);
}
async function optimisticAndUndone(): Promise<void> {
  scene("optimistic, and undone");
  const client = start(false);
  const names = queryOptions({ queryKey: ["names"], queryFn: () => answer(10, ["a", "b"]) });
  const list = new QueryObserver(client, names), stop = list.subscribe((r) => say(`list ${r.data?.join(",") ?? "none"}`));
  await clock.advance(20);
  const observer = new MutationObserver(client, {
    mutationFn: (name: string): Promise<string> => (name === "bad" ? refusal(10, "refused") : answer(10, name)),
    onMutate: async (name: string) => { await client.cancelQueries(names); const before = client.getQueryData(names.queryKey); client.setQueryData(names.queryKey, (old) => [...(old ?? []), name]); return { before }; },
    onError: (_error, _name, undo) => { client.setQueryData(names.queryKey, undo?.before); }, onSettled: () => client.invalidateQueries({ queryKey: names.queryKey }),
  });
  const stopIt = observer.subscribe((r) => say(`mutation ${r.status} ${r.error?.message ?? "-"}`));
  told("good", observer.mutate("c")); await clock.advance(50);
  told("bad", observer.mutate("bad", { onError: (error) => say(`its onError ${error.message}`) })); await clock.advance(50);
  stop(); stopIt();
  finish(client);
}
async function mutationsThatTryAgain(): Promise<void> {
  scene("mutations that try again, wait and queue");
  const client = start(false);
  client.mount();
  let calls = 0;
  const again = new MutationObserver(client, { mutationFn: (): Promise<number> => { calls += 1; say(`call ${calls}`); return calls < 3 ? refusal(1, `no ${calls}`) : answer(1, calls); }, retry: 2, retryDelay: 10 });
  const stop = again.subscribe((r) => say(`${r.status} fail=${r.failureCount} paused=${r.isPaused}`));
  told("retry", again.mutate()); await clock.advance(100);
  const queued = (name: string, delay: number) => new MutationObserver(client, { scope: { id: "queue" }, mutationKey: ["q", name], mutationFn: () => { say(`run ${name}`); return delay < 0 ? refusal<string>(5, name) : answer(delay, name); } });
  told("one", queued("one", 20).mutate()); told("two", queued("two", -1).mutate()); told("three", queued("three", 1).mutate());
  await clock.advance(1);
  say(client.getMutationCache().findAll({ mutationKey: ["q"] }).map((mutation) => `${mutation.state.status}${mutation.state.isPaused ? "*" : ""}`).join(" "));
  await clock.advance(50);
  onlineManager.setOnline(false);
  told("offline", queued("offline", 5).mutate());
  await clock.advance(50);
  say(`${client.getMutationCache().find({ mutationKey: ["q", "offline"] })?.state.isPaused ?? "?"}`);
  onlineManager.setOnline(true);
  await clock.advance(50);
  stop(); client.unmount();
  finish(client);
}
async function mutationsThatGoWrong(): Promise<void> {
  scene("mutations that go wrong");
  const client = start(false);
  told("no mutationFn", new MutationObserver<number>(client, {}).mutate());
  await clock.advance(1);
  told("onMutate throws", new MutationObserver(client, { mutationFn: () => { say("never"); return 1; }, onMutate: () => { throw new Error("before"); }, onError: (error) => say(`onError ${error.message}`) }).mutate());
  await clock.advance(1);
  told("onSuccess throws", new MutationObserver(client, { mutationFn: () => 1, onSuccess: () => { throw new Error("after"); }, onError: (error) => say(`onError ${error.message}`), onSettled: (data, error) => say(`onSettled ${data ?? "none"} ${error?.message ?? "-"}`) }).mutate());
  await clock.advance(1);
  const observer = new MutationObserver(client, { mutationKey: ["one"], mutationFn: () => 1 });
  const stop = observer.subscribe((r) => say(r.status));
  told("mutate", observer.mutate()); await clock.advance(1);
  observer.setOptions({ mutationKey: ["two"], mutationFn: () => 2 }); await clock.advance(1);
  client.setMutationDefaults(["two"], { onSuccess: (data) => say(`default onSuccess ${json(data)}`) });
  observer.setOptions({ mutationKey: ["two"], mutationFn: () => 2 });
  told("mutate", observer.mutate()); await clock.advance(1);
  stop();
  finish(client);
}
async function whatDidNotChange(): Promise<void> {
  scene("what did not change is kept");
  const before = { a: 1, list: [{ x: 1 }, { x: 2 }], deep: { same: { y: 1 }, other: [1, 2] } }, { list, deep } = before, [one, two] = list, { same, other } = deep;
  const after = replaceEqualDeep(before, { a: 1, list: [{ x: 1 }, { x: 3 }, { x: 4 }], deep: { same: { y: 1 }, other: [1, 2] } });
  say(`${after === before} ${after.list === list} ${after.list[0] === one} ${after.list[1] === two} ${after.deep === deep} ${after.deep.same === same} ${after.deep.other === other} ${json(after)}`);
  say(`${replaceEqualDeep(before, { a: 1, list: [{ x: 1 }, { x: 2 }], deep: { same: { y: 1 }, other: [1, 2] } }) === before} ${replaceEqualDeep(1, 2)} ${replaceEqualDeep([1, 2, 3], [1, 2]).length}`);
}
for (const run of [oneObserverAskShow, threeRepetitionsEachAfter, retryAndRetrydelayAs, oneRequestPerKey, staletime, refetchinterval, focusAndNetwork, aHiddenAppWaits, cancel, enabledAndSkiptoken, placeholderdataKeeppreviousdataAndSelect, initialdata, writeToTheCache, keysAndFilters, invalidateRefetchAndReset, fetchPrefetchEnsureAnd, infinite, severalQueries, onlyWhatWasRead, aMutationStepBy, optimisticAndUndone, mutationsThatTryAgain, mutationsThatGoWrong, whatDidNotChange]) await run();
console.log("QUERY_DONE");
