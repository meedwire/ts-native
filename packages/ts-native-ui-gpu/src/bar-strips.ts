// The bars of the app (`ts-native-ui/app-bar`) behind what the system writes over the ends of a window: the clock of a phone above the page and
// its gesture line below. The page stays between them, and each bar that touches its end lends it its color. Only for the hosts of an app that has one.
import { mem } from "native:mem";
import type { GPUColor } from "@meedwire/native-webgpu";
import { BAR_CLASS, BOTTOM_CLASS } from "@meedwire/ts-native-ui/app-bar";
import { Q_BITS, Q_EDGES, Q_FILL, Q_RECT, Q_SHAPE, QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { addressOf, type Place } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import type { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { B_TOP, F_NONE, N_BITS, N_H, N_W, N_X, N_Y, NODE, PX, S_FILL, S_FLAGS, S_OPACITY, S_RADII, styleOf } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import type { QuadStrips } from "./quad-frame.ts";

/** What of the window (`QuadWindow`) this looks at, in pixels, and what it changes. */
export interface StrippedPage {
  readonly top: number; readonly width: number; readonly height: number; readonly outerWidth: number; readonly outerHeight: number; readonly scale: number;
  readonly around: GPUColor;
  above: GPUColor;
  below: GPUColor;
}

export function isNamed(classes: string | undefined, name: string): boolean { return (" " + (classes ?? "") + " ").includes(" " + name + " "); }
/** Whether it is shown and touches an end of the page from side to side. */
export function isAtEnd(screen: Screen, place: Place, below: boolean): boolean {
  const near = PX / 2 / screen.scale, n = addressOf(place.node);
  if (place.gone || (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0 || mem.readI32(n, N_X) > near || mem.readI32(n, N_W) < screen.width * PX - near) return false;
  const top = mem.readI32(n, N_Y);
  return below ? top + mem.readI32(n, N_H) >= screen.height * PX - near : top <= near;
}
// The bar at an end of the page, the last one when two pages are there: 0 = none.
function barAt(screen: Screen, name: string, below: boolean): number {
  let found = 0;
  for (const place of screen.tree.sized) if (isNamed(place.element?.className, name) && isAtEnd(screen, place, below)) found = addressOf(place.node);
  return found;
}
export function paintedOver(fill: number, under: GPUColor, opacity = 1): GPUColor {
  const a = (fill >>> 24) / 255 * opacity, mix = (at: number, was: number): number => ((fill >> at) & 255) / 255 * a + was * (1 - a);
  return { r: mix(0, under.r), g: mix(8, under.g), b: mix(16, under.b), a: 1 };
}
function levelByte(part: number): number { return Math.round(part * 255); }
function writeStrip(q: number, page: StrippedPage, color: GPUColor): void {
  mem.writeF32(q, 0, 0);
  mem.writeF32(q, 4, 0);
  mem.writeF32(q, 8, page.width);
  mem.writeF32(q, 12, page.height);
  mem.writeF64(q, Q_SHAPE, 0);
  mem.writeF64(q, Q_FILL, 0);
  mem.writeI32(q, Q_FILL, (255 << 24) | (levelByte(color.b) << 16) | (levelByte(color.g) << 8) | levelByte(color.r));
  mem.writeI32(q, Q_EDGES, 0);
  mem.writeI32(q, Q_BITS, Q_RECT);
}
// Beside the page too, where the system covers a side of it: only a whole box hides what is under it there.
function beside(n: number, page: StrippedPage): number {
  if (page.width === page.outerWidth) return 0;
  const s = styleOf(n);
  for (let i = 0; i < 4; i++) if (mem.readI32(s, S_RADII + i * 4) !== 0) return 0;
  return mem.readI32(s, S_FILL) >>> 24 === 255 ? Math.round(mem.readI32(n, N_H) / PX * page.scale) : 0;
}
// What is behind the modals (`::backdrop`, the first thing in each) covers the window up to its ends.
function dim(page: StrippedPage, screen: Screen): boolean {
  const near = PX / 2 / screen.scale;
  let dims = false;
  for (const { place } of screen.tree.tops) {
    const n = addressOf(place.node) + NODE, s = styleOf(n), fill = mem.readI32(s, S_FILL);
    if (place.gone || (mem.readI32(n, N_BITS) & B_TOP) === 0 || (mem.readI32(s, S_FLAGS) & F_NONE) !== 0 || fill >>> 24 === 0) continue;
    if (mem.readI32(n, N_X) > near || mem.readI32(n, N_Y) > near || mem.readI32(n, N_W) < screen.width * PX - near || mem.readI32(n, N_H) < screen.height * PX - near) continue;
    page.above = paintedOver(fill, page.above, mem.readF32(s, S_OPACITY));
    page.below = paintedOver(fill, page.below, mem.readF32(s, S_OPACITY));
    dims = true;
  }
  return dims;
}
export function barStrips(page: StrippedPage, screen: Screen, quads: number): QuadStrips | undefined {
  const under = page.outerHeight - page.top - page.height, top = barAt(screen, BAR_CLASS, false), foot = barAt(screen, BOTTOM_CLASS, true);
  if (top !== 0) page.above = paintedOver(mem.readI32(styleOf(top), S_FILL), page.around);
  if (foot !== 0) page.below = paintedOver(mem.readI32(styleOf(foot), S_FILL), page.around);
  const dims = dim(page, screen);
  if (top === 0 && foot === 0 && !dims) return undefined;
  writeStrip(quads, page, page.above);
  writeStrip(quads + QUAD, page, page.below);
  return { width: page.outerWidth, height: page.outerHeight, above: top === 0 ? dims ? page.top : 0 : page.top + beside(top, page), below: foot === 0 ? dims ? under : 0 : under + beside(foot, page) };
}
