// The one service worker of the app, and what is asked for it. Its file is in the program: with the app closed the system opens the program, which
// runs that file as it always does, and the events find their listeners.
import { console } from "native:console";
import { whenExtended } from "native:link";
import { Engine, saying } from "./engine.ts";
import { begin, leastInterval, openSystem } from "./host.ts";
import { fire } from "./worker-events.ts";

const engine = new Engine(openSystem(), (tag, periodic, lastChance) => fire(periodic ? "periodicsync" : "sync", tag, lastChance));

/** What the app has to say for the system to open it. A class says it because it is in the program only for who uses it. */
abstract class Woken {}
whenExtended(Woken, {
  androidPermissions: ["android.permission.RECEIVE_BOOT_COMPLETED", "android.permission.ACCESS_NETWORK_STATE"],
  androidServices: { "dev.nativets.extended.JobServiceOfProgram": { "android:permission": "android.permission.BIND_JOB_SERVICE", "android:exported": "false" } },
  infoPlist: { UIBackgroundModes: ["fetch", "processing"], BGTaskSchedulerPermittedIdentifiers: ["$(PRODUCT_BUNDLE_IDENTIFIER).refresh", "$(PRODUCT_BUNDLE_IDENTIFIER).sync"] },
});

function needsActive(): void {
  if (!engine.isActive()) throw new DOMException("there is no active service worker: wait for navigator.serviceWorker.ready", "InvalidStateError");
}

export class SyncManager {
  /** Sends `sync` with this tag once, as soon as there is a network, also with the app closed. One that fails is tried again 5 minutes and then 15 minutes later. */
  async register(tag: string): Promise<void> {
    needsActive();
    engine.add(tag);
  }
  /** The tags that are not done yet. */
  async getTags(): Promise<string[]> { return engine.tags(false); }
}
export interface BackgroundSyncOptions {
  /** The least time between two events, in ms. Each system has its own least (15 minutes in Android and iOS, 1 in macOS and Windows), and may take longer. */
  minInterval?: number;
}
export class PeriodicSyncManager {
  /** Sends `periodicsync` with this tag again and again, also with the app closed. */
  async register(tag: string, { minInterval = 0 }: BackgroundSyncOptions = {}): Promise<void> {
    if (!(minInterval >= 0 && minInterval <= Number.MAX_SAFE_INTEGER)) throw new TypeError("minInterval is a time in ms");
    needsActive();
    engine.addPeriodic(tag, Math.max(leastInterval, minInterval));
  }
  async getTags(): Promise<string[]> { return engine.tags(true); }
  async unregister(tag: string): Promise<void> { engine.removePeriodic(tag); }
}

export class ServiceWorkerRegistration extends Woken {
  readonly sync = new SyncManager();
  readonly periodicSync = new PeriodicSyncManager();
  /** Takes out all that waits. What is running goes to its end. */
  async unregister(): Promise<boolean> {
    const was = engine.isActive();
    if (was) engine.clear();
    return was;
  }
}
export const registration = new ServiceWorkerRegistration();

let installing = false, waiting: (() => void)[] = [];

async function install(): Promise<void> {
  try { await fire("install"); } catch (error) {
    console.error("native-background: the service worker is not in use, because its install failed: " + saying(error));
    return;
  }
  engine.activate();
  const ready = waiting;
  waiting = [];
  for (const done of ready) done();
  // As in the web, one that fails here is in use all the same.
  try { await fire("activate"); } catch (error) { console.error("native-background: the activate of the service worker failed: " + saying(error)); }
}

/** `install` and `activate` are for the first time, and for the one after `unregister`. */
export function start(): void {
  if (installing || engine.isActive()) return;
  installing = true;
  void install().then((): void => { installing = false; });
}
export function isActive(): boolean { return engine.isActive(); }
export async function whenActive(): Promise<ServiceWorkerRegistration> {
  if (!engine.isActive()) await new Promise<void>((done) => { waiting.push(done); });
  return registration;
}

begin(engine);
