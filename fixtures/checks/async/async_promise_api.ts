// The Promise object API on the async scheduler: new Promise (the executor
// runs now, a throw rejects, only the first resolve/reject counts), then /
// catch / finally (handlers from the queue, after the synchronous code; a
// returned promise is adopted; a non-function handler passes the outcome on),
// Promise.resolve / reject / all / allSettled / race, and await of a promise.
// Compared with Node line by line.
import { console } from "native:console";
import { setTimeout } from "native:timers";

const order: string[] = [];
const log = (text: string): void => {
  order.push(text);
};

const first = new Promise<number>((resolve, reject) => {
  log("executor");
  resolve(1);
  resolve(2);
  reject(new Error("ignored"));
});
first.then((value: number): number => {
  log("then1 " + value);
  return value + 1;
}).then((value: number): void => {
  log("then2 " + value);
});
log("sync");

new Promise<string>(() => {
  throw new Error("thrown");
}).catch((error: Error): void => log("caught " + error.message));

Promise.resolve(10)
  .then((value: number): Promise<number> => new Promise<number>((resolve) => setTimeout(() => resolve(value * 2), 2)))
  .then((value: number): void => log("adopted " + value));

Promise.reject(new Error("passes"))
  .then(undefined)
  .catch((error: Error): string => {
    log("through " + error.message);
    return "value";
  })
  .finally((): void => log("finally"))
  .then((value: string): void => log("after finally " + value));

Promise.allSettled([Promise.resolve("a"), Promise.reject(new Error("b")), 3]).then((entries: PromiseSettledResult<unknown>[]): void => {
  log("settled " + entries.map((entry: PromiseSettledResult<unknown>): string => entry.status).join(","));
});

Promise.all([Promise.resolve(1), Promise.reject(new Error("all failed")), Promise.resolve(3)])
  .catch((error: Error): void => log("all " + error.message));

const ticks: string[] = [];
Promise.resolve().then((): void => {
  ticks.push("a1");
}).then((): void => {
  ticks.push("a2");
});
Promise.resolve().then((): void => {
  ticks.push("b1");
}).then((): void => {
  ticks.push("b2");
});

async function waitFor(ms: number, text: string): Promise<string> {
  const value = await new Promise<string>((resolve) => setTimeout(() => resolve(text), ms));
  return value + "!";
}

Promise.race([waitFor(30, "slow"), waitFor(5, "fast")]).then((winner: string): void => log("race " + winner));

setTimeout(() => {
  console.log(order.join("\n"));
  console.log("ticks " + ticks.join(","));
}, 60);
