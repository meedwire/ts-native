// The components of the system in the page. They are under it: where one is, the page is painted open (`paintHole`), so what the page has over
// it is seen there, and cuts it, as over any other element. After each paint they are taken to where the page has them.
import { mem } from "native:mem";
import { sameProps, type NativeMount } from "@meedwire/ts-native-ui";
import { NATIVE, nativeCount, nativeTable } from "./paint";
import type { Tree } from "./tree";

// What one element has of the system. VIEW: 0 until it is first in view. TOLD: it knows the props it has now.
export interface NativeHeld { mount: NativeMount; view: number; told: boolean; seen: boolean; left: number; top: number; width: number; height: number }
export function newNative(mount: NativeMount): NativeHeld { return { mount, view: 0, told: false, seen: false, left: 0, top: 0, width: 0, height: 0 }; }
// The one of an element goes on in the one that took its place.
export function carryNative(from: NativeHeld, to: NativeHeld): void {
  if (from.view === 0 || to.view !== 0 || from.mount.about !== to.mount.about) return;
  to.view = from.view;
  to.told = from.told && sameProps(from.mount.props, to.mount.props);
  to.seen = from.seen;
  to.left = from.left; to.top = from.top; to.width = from.width; to.height = from.height;
  from.view = 0;
}

// What the window of a system does with them. Lengths are pixels, from the corner of the window.
export interface NativeLayer {
  add: (view: number) => void;
  place: (view: number, left: number, top: number, width: number, height: number) => void;
  hide: (view: number) => void;
  remove: (view: number) => void;
  // Something changed outside of a frame: the window draws one.
  ask: () => void;
}

function rowOf(node: number): number {
  for (let i = 0; i < nativeCount; i++) if (mem.readI32(nativeTable, i * NATIVE) === node) return nativeTable + i * NATIVE;
  return 0;
}
// LEFT and TOP: where the page is in the window. Returns how many are in view.
export function settleNatives(tree: Tree, layer: NativeLayer, left: number, top: number): number {
  for (const lost of tree.lostNatives.splice(0)) {
    layer.remove(lost.view);
    lost.mount.destroy(lost.view);
  }
  let seen = 0;
  for (let i = tree.natives.length - 1; i >= 0; i--) {
    const place = tree.natives[i]!, held = place.native;
    if (held === undefined) { tree.natives.splice(i, 1); continue; }
    const row = rowOf(place.node);
    if (row === 0) {
      if (held.seen) { held.seen = false; layer.hide(held.view); }
      continue;
    }
    seen += 1;
    if (held.view === 0) {
      held.view = held.mount.create();
      layer.add(held.view);
    }
    if (!held.told) { held.told = true; held.mount.update(held.view); }
    const l = mem.readI32(row, 4) + left, t = mem.readI32(row, 8) + top, w = mem.readI32(row, 12), h = mem.readI32(row, 16);
    if (held.seen && l === held.left && t === held.top && w === held.width && h === held.height) continue;
    held.seen = true;
    held.left = l; held.top = t; held.width = w; held.height = h;
    layer.place(held.view, l, t, w, h);
  }
  return seen;
}
