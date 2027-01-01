// What the web has no name for: something that goes on with the app closed. The rest is given with the names of the web: see `package.json`.
import type { Here, ServiceClass, ServiceKind } from "./service.ts";

export { BackgroundService, type ServiceClass, type ServiceKind, type ServiceNotification, type ServiceRun } from "./service.ts";

/**
 * Gives `made` its name, at the top of a module: a program that the system opens runs its modules, and there it has to find every name. The name is
 * kept by the system, so it stays the same in every version of the app.
 */
export function registerBackground<Kind extends ServiceKind>(name: string, made: ServiceClass<Kind> & Here<Kind>): void { made.enroll(name, made); }

class Background {
  /** Starts the service, now and whenever the system ends it, until it ends by itself or is taken out. One that is started already goes on. */
  async start<Kind extends ServiceKind>(made: ServiceClass<Kind> & Here<Kind>): Promise<void> { made.begin(made); }
  /** Tells the service to end, and takes it from the system. */
  async unregister(made: ServiceClass<ServiceKind>): Promise<void> { made.remove(made); }
}
export const background = new Background();
