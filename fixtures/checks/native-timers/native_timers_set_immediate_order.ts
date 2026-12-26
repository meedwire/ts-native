// setImmediate/clearImmediate follow Node's loop: nextTick and promise jobs run
// before the check phase, every immediate drains them after its callback, an
// immediate queued from an immediate waits for the next turn, and inside a timer
// callback the immediate runs before a new setTimeout(0).
import { console } from "native:console";
import { clearImmediate, setImmediate, setTimeout } from "native:timers";
import process from "native:process";

const order: string[] = [];

async function microtask(label: string): Promise<void> {
  await 0;
  order.push(label);
}

setImmediate((a: number, b: string) => {
  order.push(`immediate-1 ${a} ${b}`);
  process.nextTick(() => order.push("tick-from-immediate-1"));
  microtask("promise-from-immediate-1");
  setImmediate(() => order.push("immediate-nested"));
}, 7, "x");

const cancelled = setImmediate(() => order.push("cancelled-must-not-run"));
setImmediate(() => order.push("immediate-2"));
clearImmediate(cancelled);
clearImmediate(undefined);

process.nextTick(() => order.push("tick"));
microtask("promise");

setTimeout(() => {
  setTimeout(() => {
    order.push("timeout-inner");
    console.log(order.join("\n"));
    console.log("NATIVE_TIMERS_SET_IMMEDIATE_ORDER_DONE");
  }, 0);
  setImmediate(() => order.push("immediate-from-timeout"));
}, 20);

const handle = setImmediate(() => order.push("ref-handle"));
console.log(handle.hasRef() === true, handle.unref() === handle, handle.ref() === handle);
