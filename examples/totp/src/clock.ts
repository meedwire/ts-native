// The second of the clock, for as long as the person can see the app.
import { effect, isAppVisible, signal, type Signal } from "@meedwire/ts-native-ui";
import { setTimeout } from "native:timers";
import { secondsLeft } from "./totp.ts";
import { here } from "./vault.ts";

const second = signal(0);
let round = 0;
// What changes less than once a second, for each period in use: whoever reads it is only made again when it changes.
interface Turn { period: number; from: Signal<number>; ending: Signal<boolean> }
const turns: Turn[] = [];

function follow(turn: Turn, now: number): void {
  turn.from.set(now - now % turn.period);
  turn.ending.set(secondsLeft(turn.period, now) <= 5);
}
function turnOf(period: number): Turn {
  const known = turns.find((turn) => turn.period === period);
  if (known !== undefined) return known;
  const made: Turn = { period, from: signal(0), ending: signal(false) };
  follow(made, second.get());
  turns.push(made);
  return made;
}

export function seconds(): number { return second.get(); }
// The second the code of now started at.
export function turnStart(period: number): number { return turnOf(period).from.get(); }
export function isEnding(period: number): boolean { return turnOf(period).ending.get(); }

function look(mine: number): void {
  if (mine !== round) return;
  const now = here().now(), at = Math.floor(now / 1000);
  second.set(at);
  for (const turn of turns) follow(turn, at);
  setTimeout(() => look(mine), 1001 - (now % 1000));
}
export function startClock(): void {
  effect(() => {
    round++;
    if (isAppVisible()) look(round);
  });
}
