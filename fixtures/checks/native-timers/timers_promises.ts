// native:timers/promises against Node: setTimeout/setImmediate resolve with
// their value in timer/check order, scheduler.wait/yield, an aborted signal
// (before or during the wait) rejects with AbortError carrying the reason,
// and `ref: false` (the process ends without waiting for it).
import { console } from "native:console";
import timers, { scheduler, setImmediate, setTimeout } from "native:timers/promises";
import "native:string";

function describe(error: unknown): string {
  if (!(error instanceof Error)) return "non-error";
  const e = error as Error & { code?: string; cause?: unknown };
  return e.name + " " + e.code + " " + e.message + (e.cause !== undefined ? " cause=" + String(e.cause) : "");
}

async function main(): Promise<void> {
  const order: string[] = [];
  const a = setTimeout(5, "timeout").then((value: string): void => { order.push(value); });
  const b = setImmediate("immediate").then((value: string): void => { order.push(value); });
  await Promise.all([a, b]);
  console.log(order.join(","));
  console.log(await timers.setTimeout(1, 42), await timers.setImmediate(true));
  await scheduler.wait(1);
  await scheduler.yield();
  console.log("scheduler ok");

  const before = new AbortController();
  before.abort("early");
  try { await setTimeout(10, "x", { signal: before.signal }); } catch (error) { console.log(describe(error)); }

  const during = new AbortController();
  const pending = setTimeout(1000, "never", { signal: during.signal });
  setImmediate().then((): void => { during.abort("late"); });
  try { await pending; } catch (error) { console.log(describe(error)); }

  const immediate = new AbortController();
  immediate.abort("now");
  try { await setImmediate("y", { signal: immediate.signal }); } catch (error) { console.log(describe(error)); }

  console.log("before unref");
  // An unref'd timer does not keep the process alive: nothing prints after this.
  console.log(await setTimeout(1, "unref", { ref: false }));
  console.log("done");
}

main();
