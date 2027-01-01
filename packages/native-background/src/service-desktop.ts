// A computer: the system opens the app once more for each service, with no window, and again if that process dies. What the agent of the system has
// is all that is kept: it is there while the service is wanted.
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { opened, SERVICE, writtenName } from "./opened.ts";
import { leave } from "./process.ts";
import { onTold, putService, takeService } from "./service-agent.ts";
import { keepService, serviceName, serviceNames, serviceOf } from "./service-names.ts";
import { runService, type ServiceEntry } from "./service-run.ts";

let looked = false;

async function runWritten(written: string): Promise<void> {
  const name = serviceNames().find((one) => writtenName(one) === written), entry = name === undefined ? undefined : serviceOf(name);
  if (name !== undefined && entry !== undefined) {
    const told = new AbortController();
    onTold(written, (): void => { told.abort(); });
    await runService(name, entry, told.signal, (problem: string): void => { console.error("native-background: " + problem); });
    // Who told it to end has already taken it back, or is the system, which opens it again.
    if (told.signal.aborted) { leave(); return; }
  }
  takeService(written);
  leave();
}

export function enrollService(made: object, name: string, entry: ServiceEntry): void {
  keepService(made, name, entry);
  const what = opened();
  if (looked || what?.startsWith(SERVICE) !== true) return;
  looked = true;
  // After the modules, when every name is registered.
  setTimeout((): void => { void runWritten(what.slice(SERVICE.length)); }, 0);
}
export function startService(made: object): void { putService(writtenName(serviceName(made))); }
export function endService(made: object): void { takeService(writtenName(serviceName(made))); }
