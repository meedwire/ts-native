// What native-query does otherwise than @tanstack/query-core, on purpose (KNOWN_ISSUES §621): the timers that are left, and what an error is.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";
import { setTimeout as laterForReal } from "native:timers";
import { MutationObserver, notifyManager, QueryClient, QueryObserver, timeoutManager } from "@meedwire/native-query";

let last = 0;
const alarms = new Map<number, () => void>();
const add = (run: () => void): number => { last += 1; alarms.set(last, run); return last; };
const remove = (id: number): void => { alarms.delete(id); };
const settle = (): Promise<void> => new Promise<void>((resolve) => { laterForReal(resolve, 2); });
const says = (name: string, good: boolean): void => console.log(`${name}: ${good ? "ok" : "NO"}`);

// A program that has nothing else to do does not wait for the cleaning: this query would hold it for five minutes.
await new QueryClient().fetchQuery({ queryKey: ["real clock"], queryFn: () => 1 });

timeoutManager.setTimeoutProvider({ setTimeout: add, clearTimeout: remove, setInterval: add, clearInterval: remove });
notifyManager.setScheduler((callback) => callback());

const client = new QueryClient();
const observer = new QueryObserver(client, { queryKey: ["one"], queryFn: async () => 1 });
const stop = observer.subscribe(() => {});
await settle();
says("no timer while somebody looks", observer.getCurrentResult().isSuccess && alarms.size === 0);
stop();
says("one, the cleaning, when nobody does", alarms.size === 1);
const again = observer.subscribe(() => {});
await settle();
says("none when somebody comes back", alarms.size === 0);
again();
for (const run of [...alarms.values()]) run();
says("the cleaning takes the query", client.getQueryCache().getAll().length === 0);
alarms.clear();

await client.fetchQuery({ queryKey: ["two"], queryFn: () => 2 });
const saving = new MutationObserver(client, { mutationFn: (value: number) => value }), stopSaving = saving.subscribe(() => {});
await saving.mutate(1);
says("a mutation that somebody follows has none", alarms.size === 1);
stopSaving();
says("one for a query and one for a mutation", alarms.size === 2);
client.clear();
says("none after clear", alarms.size === 0);

const quick = new QueryObserver(client, { queryKey: ["three"], queryFn: async () => 3, refetchInterval: 50, staleTime: 10 });
const leave = quick.subscribe(() => {});
await settle();
says("with refetchInterval and staleTime, one of each", alarms.size === 2);
leave();
says("and only the cleaning after it", alarms.size === 1);
client.clear();

const broken = async (thrown: unknown): Promise<void> => {
  try {
    await client.fetchQuery({ queryKey: ["broken"], queryFn: (): number => { throw thrown; } });
  } catch (error) {
    console.log(error instanceof Error ? `${error.name} ${error.message} ${error.cause === thrown}` : "not an Error");
  }
};
await broken("a text");
await broken(42);
await broken({ code: 7 });
await broken(new TypeError("its own"));

console.log("QUERY_OURS_DONE");
