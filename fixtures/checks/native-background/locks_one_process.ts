// `navigator.locks` inside one process: the order of the requests, who shares, who does not wait, who gives up, and what is refused.
import { console } from "native:console";
import { setTimeout } from "native:timers";

const rest = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
const locks = navigator.locks;
async function refused(what: string, asked: Promise<unknown>): Promise<void> {
  try { await asked; console.log(what, "accepted"); } catch (error) { console.log(what, error instanceof Error ? error.name : "another error"); }
}
const session = "session of the fixture / Á?";
const first = locks.request(session, async ({ name, mode }) => {
  console.log("first", name === session, mode);
  await rest(30);
  console.log("first ends");
  return 42;
});
const readers = ["a", "b"].map((who) => locks.request(session, { mode: "shared" }, async (lock) => {
  console.log("reader", who, lock?.mode ?? "none");
  await rest(10);
}));
const last = locks.request(session, () => { console.log("last"); });
console.log("asked");
await refused("gives up", locks.request(session, { signal: AbortSignal.timeout(5) }, () => { console.log("never"); }));
console.log(await locks.request(session, { ifAvailable: true }, (lock) => lock === null ? "it is taken" : "it is free"));
console.log("result", await first);
await Promise.all([...readers, last]);
console.log(await locks.request(session, { ifAvailable: true }, (lock) => lock === null ? "it is taken" : "it is free"));
await refused("a name with -", locks.request("-session", () => {}));
await refused("a signal that does not wait", locks.request(session, { signal: new AbortController().signal, ifAvailable: true }, () => {}));
await refused("aborted before", locks.request(session, { signal: AbortSignal.abort() }, () => {}));
await refused("an error of the callback", locks.request(session, () => { throw new RangeError("no"); }));
console.log("LOCKS_ONE_PROCESS_DONE");
