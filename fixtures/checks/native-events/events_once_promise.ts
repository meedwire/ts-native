// events.once(emitter, name): a promise of the next event's arguments (its
// listeners go away once it settles); an 'error' first rejects it. Works with
// await and with then. Compared with Node.
import { console } from "native:console";
import { EventEmitter, once } from "native:events";
import { setTimeout } from "native:timers";

const e = new EventEmitter();
async function main(): Promise<void> {
  setTimeout(() => e.emit("ready", 1, "two"), 1);
  const args = await once(e, "ready");
  console.log("ready " + args.length + " " + String(args[0]) + " " + String(args[1]) + " ready-listeners=" + e.listenerCount("ready"));
  setTimeout(() => e.emit("error", new Error("bad")), 1);
  try {
    await once(e, "never");
  } catch (error) {
    console.log("rejected " + (error instanceof Error ? error.message : "?") + " never-listeners=" + e.listenerCount("never"));
  }
  const late = once(e, "late");
  setTimeout(() => e.emit("late", "x", "y"), 1);
  late.then((values: unknown[]): void => console.log("then " + values.join("+") + " error-listeners=" + e.listenerCount("error")));
}
main();
