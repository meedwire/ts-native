// Who runs the timers and the promises of a program is its window. With none, what the system opened the program for has to do it.
import { Map } from "native:map";
import { turnIn } from "./turn.ts";

let turn: (() => void) | undefined, waits = false;
const needs = new Map<string, number>();

/** `run` is one turn of the program: what is due runs, and nothing is drawn. Who makes the program gives it. */
export function driveBackground(run: () => void): void { turn = run; }

/** While `who` runs, the program has a turn at least each `ms`; `undefined` when it does not need them any more. */
export function needTurns(who: string, ms: number | undefined): void {
  if (ms === undefined) { needs.delete(who); return; }
  needs.set(who, ms);
  if (!waits) again(0);
}
function again(ms: number): void {
  waits = true;
  turnIn(ms, (): void => {
    waits = false;
    if (needs.size === 0) return;
    turn?.();
    if (!waits) again([...needs.values()].reduce((least, one) => Math.min(least, one), Infinity));
  });
}
