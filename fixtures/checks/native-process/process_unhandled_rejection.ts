import { console } from "native:console";
import process from "native:process";
import { setTimeout } from "native:timers";

// 'uncaughtException' hears a promise that nobody handled, each one once, and the program goes on.
process.on("uncaughtException", (error: unknown, origin: string) => {
  console.log("heard", error instanceof Error ? error.message : String(error), origin);
});
async function fail(message: string): Promise<void> { throw new Error(message); }

// A nextTick job of the same turn is in time to handle it.
const soon = fail("in time");
process.nextTick(() => { soon.catch(() => { console.log("handled in time"); }); });

void fail("one");
void Promise.reject(new Error("two"));
new Promise<void>((_resolve, reject) => { setTimeout(() => { reject(new TypeError("later")); }, 10); });
setTimeout(() => { console.log("end"); }, 40);

// 'unhandledRejection' goes first, with the promise. What it throws goes to the other.
setTimeout(() => {
  process.on("unhandledRejection", (reason, promise) => {
    console.log("rejected", reason instanceof Error ? reason.message : String(reason));
    promise.catch((again: unknown) => { console.log("the same", again === reason); });
    if (reason === "last") throw new Error("from the listener");
  });
  void fail("three");
  void Promise.reject("last");
}, 60);
setTimeout(() => { console.log("still here"); }, 90);
