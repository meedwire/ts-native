# native:timers/promises

Node's `timers/promises`: `setTimeout(delay, value, { signal, ref })`, `setImmediate(value, { signal })`, `scheduler.wait`/`scheduler.yield`, and the default export. An aborted signal rejects with `AbortError` (cause: the signal's reason) and cancels the timer. The TS runtime (`runtime/index.ts`) is woven only when the module is imported; it uses native:timers, native:process's setImmediate and native:stream's AbortSignal helpers.

Not yet: `setInterval`'s async iterator.

Fixture: `fixtures/checks/native-timers/timers_promises.ts` (checked against Node).
