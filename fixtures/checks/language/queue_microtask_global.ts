// queueMicrotask: callbacks run after the current synchronous code, in order,
// interleaved with promise reactions as Node's single microtask queue does, and
// before timers; a non-function argument throws ERR_INVALID_ARG_TYPE. Compared
// with Node.
import { console } from "native:console";
import { setTimeout } from "native:timers";

const lines: string[] = [];
setTimeout((): void => {
  lines.push("timeout");
  let index = 0;
  while (index < lines.length) {
    console.log(lines[index]!);
    index += 1;
  }
}, 0);
queueMicrotask((): void => {
  lines.push("micro 1");
  queueMicrotask((): void => {
    lines.push("micro nested");
  });
});
Promise.resolve().then((): void => {
  lines.push("promise 1");
});
queueMicrotask((): void => {
  lines.push("micro 2");
});
lines.push("sync");
try {
  // @ts-expect-error: a non-function is the TypeError Node throws
  queueMicrotask(5);
} catch (error) {
  if (error instanceof TypeError) lines.push("error " + (error as TypeError & { code?: string }).code + " " + error.message);
}
