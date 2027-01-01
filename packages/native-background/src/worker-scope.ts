// `self` in the file of a service worker. An event that never comes here has no listener to give: it is an error of compilation.
import { registration, type ServiceWorkerRegistration } from "./registration.ts";
import { listen, unlisten, type ExtendableEvent, type Listener, type PeriodicSyncEvent, type SyncEvent, type WorkerEvent } from "./worker-events.ts";

export type { ExtendableEvent, PeriodicSyncEvent, SyncEvent } from "./worker-events.ts";

/** The pages are in the same program as the worker, so they are always its own. */
export class Clients {
  async claim(): Promise<void> {}
}

export class ServiceWorkerGlobalScope {
  readonly registration: ServiceWorkerRegistration = registration;
  readonly clients = new Clients();
  /** The worker changes with the app: a new one never waits for the old. */
  async skipWaiting(): Promise<void> {}

  addEventListener(type: "activate" | "install", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "periodicsync", listener: (event: PeriodicSyncEvent) => void): void;
  addEventListener(type: "sync", listener: (event: SyncEvent) => void): void;
  addEventListener(type: WorkerEvent, listener: Listener): void { listen(type, listener); }

  removeEventListener(type: "activate" | "install", listener: (event: ExtendableEvent) => void): void;
  removeEventListener(type: "periodicsync", listener: (event: PeriodicSyncEvent) => void): void;
  removeEventListener(type: "sync", listener: (event: SyncEvent) => void): void;
  removeEventListener(type: WorkerEvent, listener: Listener): void { unlisten(type, listener); }
}
export const self = new ServiceWorkerGlobalScope();
