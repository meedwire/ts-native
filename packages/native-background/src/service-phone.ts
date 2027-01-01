// A phone: the services run in the one process of the app, beside its window. Which ones are wanted is kept, for the app that the system ended to
// start them again.
import { console } from "native:console";
import { JSON } from "native:json";
import { Map } from "native:map";
import { setTimeout } from "native:timers";
import { queueFile } from "./files.ts";
import { keepService, serviceName, serviceNames, serviceOf } from "./service-names.ts";
import { RUNS_AGAIN, runService, type ServiceEntry } from "./service-run.ts";
import { needTurns } from "./tick.ts";

/** How often a service without a window has a turn. */
const TURN = 250;

const file = queueFile("services.json", <T>(_path: string, run: () => T): T => run());
const running = new Map<string, AbortController>();
let show: (running: readonly ServiceEntry[]) => void = (): void => {}, leaving = false;

function say(problem: string): void { console.error("native-background: " + problem); }
function wanted(): string[] {
  const text = file.read();
  try { return text === undefined ? [] : JSON.parse<string[]>(text); } catch { return []; }
}
function want(name: string, on: boolean): void {
  const now = wanted();
  if (now.includes(name) !== on) file.write(JSON.stringify(on ? [...now, name] : now.filter((one) => one !== name)));
}

/** `tell` hears which ones are running, each time that this changes. */
export function showServices(tell: (running: readonly ServiceEntry[]) => void): void { show = tell; }
function changed(): void {
  const all = [...running.keys()].flatMap((name) => serviceOf(name) ?? []);
  needTurns("services", all.length === 0 ? undefined : TURN);
  show(all);
}

function launch(name: string, entry: ServiceEntry): void {
  if (running.has(name)) return;
  const told = new AbortController();
  running.set(name, told);
  try { changed(); } catch (error) {
    // The system says no to a service that starts with the app out of view.
    running.delete(name);
    needTurns("services", undefined);
    throw error;
  }
  void runService(name, entry, told.signal, say).then((): void => {
    running.delete(name);
    if (!told.signal.aborted) want(name, false);
    // Asked for again while it was ending.
    if (!leaving && wanted().includes(name)) launch(name, entry);
    else changed();
  });
}

/** Starts what is wanted and is not running. */
export function resumeServices(): void {
  leaving = false;
  let refused = false;
  for (const name of wanted()) {
    const entry = serviceOf(name);
    try { if (entry === undefined) want(name, false); else launch(name, entry); } catch { refused = true; }
  }
  // Without a window the program has no turns of its own: this is for when the person opens it.
  if (refused) setTimeout(resumeServices, RUNS_AGAIN);
}
/** The system is ending them: they stay wanted. */
export function leaveServices(): void {
  leaving = true;
  for (const told of running.values()) told.abort();
}

export function enrollService(made: object, name: string, entry: ServiceEntry): void {
  // After the modules, when every name is registered.
  if (serviceNames().length === 0) setTimeout(resumeServices, 0);
  keepService(made, name, entry);
}
export function startService(made: object): void {
  const name = serviceName(made), entry = serviceOf(name);
  if (entry === undefined) return;
  leaving = false;
  launch(name, entry);
  want(name, true);
}
export function endService(made: object): void {
  const name = serviceName(made);
  want(name, false);
  running.get(name)?.abort();
}
