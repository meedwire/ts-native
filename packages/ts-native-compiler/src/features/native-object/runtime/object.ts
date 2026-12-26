/**
 * What a program holds of an object of the system: one reference to it, given back by the scope that made it or by
 * the collector. The classes that `apple:` and `android:` generate extend it, and every member of them that returns an
 * object makes a new one, so the compiler knows who owns each reference (see ownership.ts).
 */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { isCounted, releaseReference } from "./reference.ts";

const objectMemory = foreign.lib("c");
const placeOf = objectMemory.fn<(bytes: usize) => ptr>("malloc");
const placeBack = objectMemory.fn<(place: ptr) => void>("free");

export class NativeObject {
  // The reference, which this object owns until it is given back.
  // Only for what is written here and for `nativeReferenceOf`.
  nativeHeld: ptr | null;
  // Where the collector finds it, for an object that no scope owns.
  private place: ptr | null = null;
  constructor(reference: ptr) { this.nativeHeld = reference; }
  // For the generated classes: what a call of the system receives. Nobody can reach it after the release, which the compiler places.
  get nativeReference(): ptr { return nativeReferenceOf(this); }
  // What the collector gives back later: nothing for an object that the system does not count.
  get nativeCounted(): ptr | null {
    if (this.nativeHeld === null || !isCounted(this.nativeHeld)) return null;
    const place = placeOf(8);
    mem.writePtr(place, 0, this.nativeHeld);
    this.place = place;
    return place;
  }
  // Gives the object back now, for a program that does not wait for the scope or for the collector: what is large on the GPU, or few in the system.
  nativeRelease(): void {
    const reference = this.nativeHeld;
    if (reference === null) return;
    this.nativeHeld = null;
    if (this.place !== null) mem.writeUsize(this.place, 0, 0);
    releaseReference(reference);
  }
}

/** What `nativeReference` answers, for who knows that no class answers in another way: every call of `apple:` begins here. */
export function nativeReferenceOf(object: NativeObject): ptr {
  const held = object.nativeHeld;
  if (held === null) throw new Error("native: the object was already released");
  return held;
}

// The compiler writes the calls of these two: a scope that ends gives back what it made, also when it throws.
export function __ntsc_native_object_release(held: NativeObject | null | undefined): void {
  if (held !== null && held !== undefined) held.nativeRelease();
}
// The expression of a loop runs again in the same scope: what it made before is given back.
export function __ntsc_native_object_renew<T extends NativeObject>(held: T | null | undefined, made: T | null): T | null {
  if (held !== null && held !== undefined) held.nativeRelease();
  return made;
}
// For the objects that no scope owns (runtime/kept.ts).
export function __ntsc_native_object_counted(object: NativeObject): ptr | null { return object.nativeCounted; }
export function __ntsc_native_object_give_back(place: ptr): void {
  if (mem.readUsize(place, 0) !== 0) releaseReference(mem.readPtr(place, 0));
  placeBack(place);
}
