# native:timers

`native:timers` exposes explicit timer APIs for TS Native programs. It does not
install `setTimeout` or `setInterval` as globals.

An internal timer kernel (a thread of its own, on POSIX and on Windows) dispatches TypeScript callbacks only
from the runtime thread through `__ntsc_timers_drain_turn()` (host) or
`__ntsc_timers_run_until_idle()`. The native TimerThread never stores TS
closures and never calls TS callbacks directly.

Promise timers are in `native:timers/promises`. Unsupported: `Symbol.toPrimitive` and `Symbol.dispose` on the handle.

## Cost

A timer is one 48-byte record in an open-addressing table by id (`runtime/kernel.ts`), gone when it is cancelled or fires for the last
time; its callback is in a table of the same kind on the program's side (`runtime/index.ts`). The deadline heap keeps the entries of
cancelled timers until half of it is stale, then compacts. The timer thread is woken only by a timer that became the next one, so making
and clearing one costs about what it costs in Node.

## unref / ref / hasRef

`timeout.unref()` keeps the timer firing but stops it from keeping the
`native:process` loop alive (`__ntsc_timers_phase_active` leaves it out, while
`__ntsc_timers_phase_pending` still wakes the poll for it); `ref()` restores it.
The three methods are shared top-level functions reading `this`, so a handle
allocates nothing more for them.

## setImmediate / clearImmediate

`runtime/immediate.ts` is woven only when a source imports `setImmediate` or
`clearImmediate` (capability `nativeTimers.immediate`). The callback runs in the
check phase of the `native:process` loop, after the I/O poll; nextTick and
promise jobs are drained after each immediate, and an immediate queued by an
immediate waits for the next turn.

In executables with `native:process`, the loop drains timers by phase
(`__ntsc_timers_phase_begin`/`__ntsc_timers_phase_next`, Node/libuv rule): a
timer created while the timers phase runs waits for the next turn even when its
delay already elapsed, and jobs are drained after each callback.

## The host tick

With a window, the host calls `ntui_tick` and draws after it. The tick runs `__ntsc_timers_drain_turn`: at least one ready timer, then more
until 8 ms have passed (`__NTSC_TIMERS_TURN_MS`). What is left stays in the ready ring, in order, and `ntsc_timer_wait_ready_host` returns at
once while the ring is not empty, so the host asks for another tick. Work cut in slices (`setTimeout(next, 0)`) therefore lets the window draw
between slices, however many chains of slices there are. One long callback still blocks: only the program can cut it. Checked by
`features/process/host-loop.test.ts`.

What a callback throws in the tick goes to the third name of `registerHostTickFunction`, and the other timers go on; without that name it ends the
program. A program with no timers loses that function.

## Promise jobs between timers (2026-10-02)

`__ntsc_timers_drain_ready` (run-until-idle) and `__ntsc_timers_drain_turn` (the host tick) call the weak
hook `__ntsc_timers_hook_microtasks` after each callback. When the async
scheduler is woven, the transform gives the hook a body (`__ntsc_async_drain`),
so the promise jobs a callback queued run before the next timer, as in Node.
The native:process loop already did this (`__ntsc_process_hook_microtasks`).


## A thread that wakes the program

`runtime/signal.ts` has `ntsc_timer_signal(id)`: another thread asks for the callback of a repeating timer, by the path of an elapsed one, so
every loop and host wakes up. Only a runtime that imports it (features/web) carries it, and its presence makes an executable wait for timers
at the end of `main` even when the program sets none.
