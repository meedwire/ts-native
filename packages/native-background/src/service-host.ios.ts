// iOS: the kind of the service puts its mode in the Info.plist, and the system keeps the app running while it does what the mode says: plays or
// records, follows the place, talks to a device. With none of these going on it stops the app, with its services, until it is opened again.
import { NSNotificationCenter } from "apple:Foundation";
import { UIApplicationWillTerminateNotification } from "apple:UIKit";
import { enrollService as enroll, leaveServices } from "./service-phone.ts";
import type { ServiceEntry } from "./service-run.ts";

export { endService, startService } from "./service-phone.ts";

let hears = false;
export function enrollService(made: object, name: string, entry: ServiceEntry): void {
  enroll(made, name, entry);
  if (hears) return;
  hears = true;
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(UIApplicationWillTerminateNotification, null, null, (_note): void => { leaveServices(); });
}
