// A system without services. What each one does is said in `service-desktop.ts` and `service-phone.ts`.
import type { ServiceEntry } from "./service-run.ts";

function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function enrollService(_made: object, _name: string, _entry: ServiceEntry): void { missing(); }
export function startService(_made: object): void { missing(); }
export function endService(_made: object): void { missing(); }
