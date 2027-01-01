// A phone: the system has one process of the app at a time. It opens it for the queue, and says when it is about to take it away.
import { console } from "native:console";
import { Date } from "native:date";
import { clearTimeout, setTimeout, type NativeTimeout } from "native:timers";
import type { Engine } from "./engine.ts";
import { queueFile } from "./files.ts";
import type { System } from "./system.ts";

/** What is not the same in the two. */
export interface Phone {
  /** As `wakeAt` of `System`. */
  ask(at: number | undefined): void;
  isOnline(): boolean;
}

/** How often the program has a turn while the queue runs, in ms. */
export const TURN = 50;
/** Many changes together ask the system once. */
const SETTLE = 200, LONGEST_TIMER = 0x7fffffff;
let timer: NativeTimeout | undefined, settling: NativeTimeout | undefined, wanted: number | undefined;

export function systemOf(phone: Phone): System {
  return {
    file: queueFile("background.json", <T>(_path: string, run: () => T): T => run()),
    now: (): number => Date.now(),
    later: (run: () => void, ms: number): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = ms === Infinity ? undefined : setTimeout(run, Math.min(ms, LONGEST_TIMER));
    },
    wakeAt: (at: number | undefined): void => {
      wanted = at;
      if (settling === undefined) settling = setTimeout((): void => { settle(phone); }, SETTLE);
    },
    isOnline: (): boolean => phone.isOnline(),
    say: (problem: string): void => { console.error("native-background: " + problem); },
  };
}

/** Asks now for what still waits to be asked: the program may not have another turn. */
export function settle(phone: Phone): void {
  if (settling === undefined) return;
  clearTimeout(settling);
  settling = undefined;
  phone.ask(wanted);
}

/** While the modules run: the queue starts after them, when every listener is there. */
export function beginLater(engine: Engine): void { setTimeout((): void => { engine.begin(); }, 0); }

/** All that is due, from a call of the system that waits for the end of it. */
export async function runDue(engine: Engine, phone: Phone): Promise<void> {
  engine.begin();
  await engine.work();
  settle(phone);
}

/** The least time between two runs of the same tag, in ms: neither of the two does it more often. */
export const leastInterval = 15 * 60_000;
