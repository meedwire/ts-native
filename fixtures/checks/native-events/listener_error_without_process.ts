// What a listener throws does not stop the others, and ends a program that does not have `process` too; a timeout that nobody waits for does not hold it.
import { console } from "native:console";
import { setTimeout } from "native:timers";

const controller = new AbortController(), late = AbortSignal.timeout(60_000), soon = AbortSignal.timeout(5);
controller.signal.addEventListener("abort", () => { console.log("first"); });
controller.signal.addEventListener("abort", () => { throw new Error("from a listener"); });
controller.signal.addEventListener("abort", () => { console.log("last"); });
soon.addEventListener("abort", () => {
  console.log("time", soon.aborted, late.aborted);
  controller.abort();
  console.log("after", controller.signal.aborted);
});
setTimeout(() => { console.log("still here"); }, 2);
setTimeout(() => { console.log("never"); }, 2_000);
