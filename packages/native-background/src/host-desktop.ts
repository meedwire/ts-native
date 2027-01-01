// A computer: the app may be open for days, or closed, and the system opens it again with an argument. One process at a time runs the queue.
import { console } from "native:console";
import { Date } from "native:date";
import { clearTimeout, setTimeout, type NativeTimeout } from "native:timers";
import { atEnd, privateFolder } from "@meedwire/native-app/files";
import { ask, asked, isAsked } from "./alarm.ts";
import type { Engine } from "./engine.ts";
import { queueFile } from "./files.ts";
import { between, hold } from "./lock.ts";
import { opened } from "./opened.ts";
import { isOnline, leave, onLeave } from "./process.ts";
import type { System } from "./system.ts";
import { secondsFor, SHORTEST } from "./wait.ts";

/** How long an app that is open waits for the process that the system woke to end. */
const LOOK_AGAIN = 5_000;
/** How often an app that is open looks at the queue: its services are other processes, and may add to it. */
const LOOKS = 60_000;
/** Many changes together ask the system once. */
const SETTLE = 1_000;

/** If this is the process that the system opened for the queue. */
function isWoken(): boolean { return opened() === ""; }

let timer: NativeTimeout | undefined, settling: NativeTimeout | undefined;
let wanted: number | undefined, fresh = true;

function settle(): void {
  if (settling !== undefined) clearTimeout(settling);
  settling = undefined;
  if (wanted === undefined) {
    if (isAsked()) ask(undefined);
    return;
  }
  const now = asked(), next = secondsFor(wanted, Date.now(), now);
  // The person can take it from the system without the app knowing: who opens the app gives it back.
  if (next !== now || fresh && !isWoken()) ask(next);
  fresh = false;
}

export const openSystem = (): System => ({
  file: queueFile("background.json", between),
  now: (): number => Date.now(),
  later: (run: () => void, ms: number): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, Math.min(ms, LOOKS));
  },
  wakeAt: (at: number | undefined): void => {
    wanted = at;
    if (settling === undefined) settling = setTimeout(settle, SETTLE);
  },
  isOnline,
  say: (problem: string): void => { console.error("native-background: " + problem); },
});

async function runWoken(engine: Engine): Promise<void> {
  let told = false, wait: (() => void) | undefined;
  onLeave((): void => {
    told = true;
    engine.stop();
    wait?.();
  });
  engine.begin();
  await engine.work();
  // The clock of the system may ring a little before the hour that was written.
  const soon = (wanted ?? 0) - Date.now();
  if (!told && soon > 0 && soon <= SHORTEST * 1000) {
    await new Promise<void>((done) => {
      wait = done;
      setTimeout(done, soon);
    });
    if (!told) await engine.work();
  }
  settle();
  leave();
}

/** While the modules run. The queue starts after them, when every listener is there. */
export function begin(engine: Engine): void {
  // The process of a service is for the service: what it adds to the queue runs in the app, or in the process that the system opens for it.
  const what = opened();
  if (what === undefined || what === "") setTimeout((): void => { start(engine); }, 0);
}
/** A program that is not an app has no folder, so nothing was ever kept for it: `register` is what says so. */
function ownFolder(): string | undefined { try { return privateFolder(undefined); } catch { return undefined; } }
function start(engine: Engine): void {
  const folder = ownFolder();
  if (folder === undefined) return;
  if (hold(folder + "/background.run")) {
    if (isWoken()) void runWoken(engine);
    else {
      atEnd((): void => { if (settling !== undefined) settle(); });
      engine.begin();
    }
  } else if (isWoken()) leave();
  else setTimeout((): void => { start(engine); }, LOOK_AGAIN);
}

/** The least time between two runs of the same tag, in ms. */
export const leastInterval = 60_000;
