/** A reference of Objective-C: one count of the object. */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { library } from "native:link";
import { mem } from "native:mem";

library("objc");
const objc = foreign.lib("c");
export const releaseReference = objc.fn<(object: ptr) => void>("objc_release");
export const retainReference = objc.fn<(object: ptr) => ptr>("objc_retain");

// Small values (a short NSString, a number) are written in the pointer itself: a mark at the top on ARM64, at the bottom on Intel.
const malloc = objc.fn<(bytes: usize) => ptr>("malloc");
const word = malloc(8);
export function isCounted(object: ptr): boolean {
  mem.writePtr(word, 0, object);
  return mem.readU32(word, 4) < 0x80000000 && (mem.readU32(word, 0) & 7) === 0;
}
