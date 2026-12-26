/**
 * `android:host`: who starts the program hands over the Activity here, once, and `activity` of `android:app` is it. This file
 * needs no SDK, because the host of every app imports it.
 */
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { releaseReference, retainReference } from "../../native-object/runtime/reference.ts";

let hostActivity: ptr = 0;
/** Keeps a reference of its own: the one that is given stays with who gives it. */
export function provideActivity(activity: ptr): void {
  const before = hostActivity;
  hostActivity = retainReference(activity);
  // Android makes the Activity again when the language or the size of the screen changes.
  if (mem.addr(before) !== 0) releaseReference(before);
}
export function providedActivity(): ptr {
  if (mem.addr(hostActivity) === 0) throw new Error("android: the activity is there from the first component on, not while the modules start");
  return hostActivity;
}
