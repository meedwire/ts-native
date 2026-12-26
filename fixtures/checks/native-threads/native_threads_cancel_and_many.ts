// An AbortSignal ends the wait at once, the works in the queue are not done, and thousands of tasks all answer.
import { console } from "native:console";
import "native:events";
import { background, parallel } from "native:threads";

function fib(n: number): number { return n < 2 ? n : fib(n - 1) + fib(n - 2); }

async function failureOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "no error";
  } catch (error) {
    return error instanceof Error ? error.name + ": " + error.message : "value " + String(error);
  }
}

async function main(): Promise<void> {
  const cancel = new AbortController();
  const slow = background(() => fib(30), { signal: cancel.signal });
  const list = parallel([25, 26, 27, 28, 29, 30, 30, 30, 30, 30, 30], fib, { signal: cancel.signal });
  cancel.abort();
  console.log("during", await failureOf(() => slow), "/", await failureOf(() => list));
  console.log("before", await failureOf(() => background(() => 1, { signal: cancel.signal })));

  const reason = new AbortController();
  const other = background(() => fib(25), { signal: reason.signal });
  reason.abort(new Error("the screen closed"));
  console.log("reason", await failureOf(() => other));
  const late = new AbortController();
  console.log("after", await background(() => fib(10), { signal: late.signal }));
  late.abort();

  const many: Promise<number>[] = [];
  for (let at = 0; at < 5000; at += 1) many.push(background(() => at * 2));
  let sum = 0, inOrder = true, at = 0;
  for (const one of await Promise.all(many)) {
    if (one !== at * 2) inOrder = false;
    sum += one;
    at += 1;
  }
  console.log("many", sum, inOrder);

  const items: number[] = [];
  for (let n = 0; n < 10000; n += 1) items.push(n);
  const squares = await parallel(items, (n) => n * n);
  console.log("items", squares.length, squares[9999]);
  console.log("NATIVE_THREADS_MANY_DONE");
}

main().then(() => {}, (error: unknown) => { console.log("failed", error instanceof Error ? error.message : "?"); });
