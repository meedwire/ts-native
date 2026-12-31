# native:async — async/await with JavaScript semantics

`async`/`await` is a language feature (no import). Every async function — a
top-level function, a nested function, an arrow, a method — compiles to a
stackless coroutine (`optimizer/lower-async-pass.ts`) scheduled on a microtask
queue (`runtime/index.ts`). The order is JavaScript's:

- the body runs synchronously up to its first `await`, then the caller continues;
- the code after an `await` runs from the queue, after the current synchronous
  code, even when the awaited value is already settled;
- `return v` settles the task; returning a task adopts its outcome;
- an exception that leaves the body rejects the task; `await` of a rejected
  task throws at the await, so `try/catch/finally` work across awaits;
- a rejection that nobody handled by the end of its turn ends the program with exit code 1
  (see "Rejections that nobody handled").

Fixtures compare the output with Node line by line
(`fixtures/checks/async/async_control_flow.ts`, `async_unhandled_rejection.ts`,
at O0 and O2, ARM64 and x86_64).

## Outside of every function

A module with such an `await` and the ones that import it become functions (`pipeline/module-await.ts`), run in the order of
ES modules. `runtime/unsettled.ts` ends the program with code 13 when one of them never ends (executables only).

## Where an await may sit

Anywhere in the body: inside `if`, `while`, `do/while`, `for` (condition,
update and body), `for...of`, `switch` (discriminant, case values, bodies),
labeled loops, `try`, `catch` and `finally`, and in the middle of an
expression — call arguments, operands, `&&`/`||`/`??`/`?:` (short-circuit
preserved), compound assignment, object/array/template literals. Operands
evaluated before an await are kept in temporaries, so the evaluation order is
JavaScript's (`x + await f()` reads `x` first). Native bindings and module
names (`console`, `mem`) are never copied.

`for await...of` walks a `ReadableStream` by its reader (features/web), an async iterable by its protocol, and anything that `for...of` walks with
an `await` for each value.

Not yet: `for...in` with an await in its body (rejected at compile time).

`Promise.any` is in `runtime/any.ts`, woven only when a source calls it (`nativeAsync.any`): it makes an `AggregateError`, which no other promise needs.
`Promise.withResolvers` is in `runtime/with-resolvers.ts`, in the same way. Checked against Node: `async_promise_any` (+`_o2`).

## Generators

`function*` is the same coroutine with another border: `yield` gives the value back to who called `next()`, with no queue
(`runtime/generator.ts`, woven only where one is written, and without `runtime/index.ts`). Two frame slots have another use there: see the
top of that file. `for...of` over a `Generator` resumes the frame itself, with no `{ value, done }` per turn. Fixtures: `fixtures/checks/language/generator*.ts`.

`async function*` is an async function that also stops at `yield`: `next`, `return` and `throw` give a promise each and wait in line for the body
(`runtime/async-generator.ts`, woven where one is written or a `for await` walks what may not be async).

Not yet: `yield` in a `for...in`, `yield*` and `for await` of a text, and a `ReadableStream` where an `AsyncIterable` goes (rejected at compile
time, with what to write).

An object with its own `then` is waited for as in JavaScript: its `then` runs from the queue, and only its first answer counts. The question costs
nothing in a program that writes no member called `then` (`__ntsc_async_has_then`).

## The Promise object API (2026-10-02)

A promise is a task (the same AsyncFrame), and the lowering maps the standard
library's API to this runtime:
- `new Promise(executor)` → `__ntsc_promise_new`;
- `p.then/catch/finally(...)` on a receiver whose type is the library's
  `Promise` → `__ntsc_promise_then/catch/finally`;
- `Promise.resolve/reject/all/allSettled/race` → `__ntsc_promise_*`.

A promise built by hand has no coroutine:
- `new Promise` runs the executor at once. A throw from it rejects, and only the
  first `resolve`/`reject` counts.
- `then` subscribes a new task. Its step function is a closure that runs the
  handler from the queue and settles the task with the result; a returned
  promise is adopted, and a handler that is not a function passes the outcome
  on.

The runtime is woven, and `main` drains the queue, whenever the program uses
the API, even with no async function (`usesPromiseApi`, detected with the
checker). The
timers loop without native:process drains the queue after each timer callback,
as Node does (`__ntsc_timers_hook_microtasks`).

Fixture: `fixtures/checks/async/async_promise_api.ts` (+`_o2`).

## Task layout (AsyncFrame, heap kind 7)

| slot | name | description |
|------|------|-------------|
| 0 | STATE | state the step function resumes at |
| 1 | FLAGS | 0 pending, 1 done, 2 rejected |
| 2 | RESULT | settled value; of a rejected task, where it failed (`src/api.ts:12`) |
| 3 | ERROR | rejection value |
| 4 | WAITERS | `[frame, mode, ...]` subscribed to this task, or null |
| 5 | STEP | the step function, called by the scheduler |
| 6 | HANDLED | 1 once something awaited the task |
| 7+ | variables | params, `_env` (closures/methods) and every function-level variable |

## Generated code

The constructor keeps the function's name and params: it allocates the frame,
stores params and `_env`, calls the step function once and returns the frame.

The step function `__ntsc_async_<name>_step(frame, resume, isError)` restores
the variables from the frame and runs a dispatch loop:

```
__ntsc_async_dispatch: while (true) {
  try {
    if (errorPending) { errorPending = 0; throw value; }   // a rejected await
    switch (state) { case 0: ...; state = 4; continue __ntsc_async_dispatch; ... }
  } catch (e) {
    switch (state) { case <in try>: catchVar = e; state = <catch>; break; ...
                     default: reject = 1; }
  }
  if (reject) { __ntsc_async_reject(frame, e); return; }
}
```

The body is flattened into states joined by explicit jumps. Each state's
handler is the try region it was built in; a `finally` runs through a
completion record (normal, return, throw, jump) owned by its `try`, so a
`return`/`break`/`continue` inside `try` runs the `finally` first. An await
saves every variable to the frame, stores the resume state, subscribes the
frame (`__ntsc_async_await`) and returns. A statement with no await, no
`return` and no jump out of itself stays native inside one state.

## Scheduler

`runtime/index.ts`, woven only when a source declares an async function:
`__ntsc_async_await`, `__ntsc_async_resolve`, `__ntsc_async_reject`,
`__ntsc_async_drain` and `__ntsc_async_finish`. The feature inserts a drain at
the end of `main`, before the timer loop and the test summary, and
`__ntsc_async_finish` after them; with native:process the loop drains.

## Rejections that nobody handled

A task that fails with no waiter goes to a list. `__ntsc_async_drain` empties the
queue and then tells the ones of the list that are still not handled, as Node does
after each turn; native:process does the same once its `nextTick` jobs are done.
They are told to `__ntsc_async_unhandled(error, place)`, a weak hook: alone, it
throws, and the trap writes the error and the place; native:process takes it to
`'uncaughtException'` with the origin `'unhandledRejection'`; the function that a
host registered receives it, and the program goes on.

`place` is a literal that the lowering writes in each `__ntsc_async_reject`,
`then`, `Promise.reject` and `new Promise` (`ir/source-place.ts`). A failed task
keeps the place in slot 2, and the queue carries the task itself, so an error that
goes up through several functions keeps the place where it began.

## Intrinsics

| intrinsic | description |
|-----------|-------------|
| `__ntsc_async_alloc_frame(n)` | allocates a frame with a literal slot count |
| `__ntsc_frame_load(frame, slot)` | loads a slot (literal index) |
| `__ntsc_frame_store(frame, slot, value)` | stores a slot (literal index) |
| `__ntsc_async_is_task(value)` | true for an AsyncFrame |

## `queueMicrotask` (2026-10-03)

O global `queueMicrotask(callback)` (declarado no `ts-native-types`, não na lib) é
rebaixado para `__ntsc_queue_microtask` de `runtime/microtask.ts`, que põe o
callback na mesma fila das reações de promise (`__ntsc_async_enqueue_callback`).
O callback roda depois do código síncrono, em ordem, antes dos timers. Um
argumento que não é função lança o `ERR_INVALID_ARG_TYPE` do Node, com o
"Received ..." do `native:errors`. O `microtask.ts` só é tecido quando o
programa chama `queueMicrotask`, então o `native:errors` não entra nos outros
programas async (KNOWN_ISSUES §182). Conferido com o Node:
`language_queue_microtask_global` (+`_o2`).

## Dentro de um host (2026-12-24)

Uma biblioteca (`--artifact=shared`) não tem fim do `main`: quem a chama é um host, e a fila se esvazia ao fim de cada chamada. O provider do
programa declara uma função vazia, chama-a no fim de cada entrada e diz o nome dela em `registerHostJobsFunction` (`ts-native-compiler/provider`).
`fillHostJobs` põe `__ntsc_async_drain()` no corpo quando o programa tem promessas. O segundo nome, opcional, é o da função `(error, place)` que recebe a
promise que ninguém tratou; sem promises no programa, ela sai do binário. Teste: `host-jobs.test.ts`; KNOWN_ISSUES §385.
