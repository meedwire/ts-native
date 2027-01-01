// `navigator.serviceWorker`: https://w3c.github.io/ServiceWorker, with the parts that mean something in an app.
import { isActive, registration, start, whenActive, type ServiceWorkerRegistration } from "./registration.ts";

export type { PeriodicSyncManager, ServiceWorkerRegistration, SyncManager } from "./registration.ts";

export interface RegistrationOptions {
  /** Both are the same here: the file is a module of the program. */
  type?: "classic" | "module";
}

export class ServiceWorkerContainer {
  /**
   * `script` is written `new URL("./sw.ts", import.meta.url)`, which is also what puts the file in the program. There is one service worker in an app.
   * As in the web, the promise may end before the worker is in use: that is `ready`.
   */
  async register(script: URL, _options?: RegistrationOptions): Promise<ServiceWorkerRegistration> {
    if (script.protocol !== "app:") throw new DOMException("a service worker is a file of the app, and this is " + script.href, "SecurityError");
    start();
    return registration;
  }
  async getRegistration(): Promise<ServiceWorkerRegistration | undefined> { return isActive() ? registration : undefined; }
  /** Ends when there is a service worker in use. */
  get ready(): Promise<ServiceWorkerRegistration> { return whenActive(); }
}
export const serviceWorker = new ServiceWorkerContainer();
