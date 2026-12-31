// The boxes of the lines, as a chain per text or inline box, and the stack of the layouts in progress.
import { mem } from "native:mem";
import { reserveRegion } from "./memory";
import { N_EXTRA } from "./tables";

// line breaks) and the items become lines. A line is cut at the last opportunity that fits: after a space, after a hyphen,
// around an atomic box. The space before a cut hangs and takes no room.

// FRAGMENT: next one of the same node, x, y, width, height, baseline, first piece, end piece. Relative to the block that
// holds the lines. A first piece of -1 is the first one, after a space. A text with one line in a block of its own has none.
// CUT: the room of the glyphs when the line ends in an ellipsis, right after the last one that fits; -1 = nothing of it is painted, 0 = all.
// Below -1, the line is justified: each of its spaces is wider by -1 - CUT.
export const FRAGMENT = 36;
export const G_NEXT = 0, G_X = 4, G_Y = 8, G_W = 12, G_H = 16, G_BASE = 20, G_FIRST = 24, G_END = 28, G_CUT = 32;
export const fragmentTable = reserveRegion(1 << 26);
let fragmentTop = 1, fragmentFree = 0, lastFragment = 0, lastFragmentOf = 0;

// Scratch for the layouts in progress, used as a stack.
export const scratch = reserveRegion(1 << 26);
let scratchTop = 0;
export function scratchMark(): number { return scratchTop; }
export function scratchTake(bytes: number): number {
  scratchTop += bytes;
  return scratch + scratchTop - bytes;
}
export function scratchReset(mark: number): void { scratchTop = mark; }

export function newFragment(n: number, x: number, y: number, w: number, h: number, base: number, first: number, end: number): void {
  let g = fragmentFree;
  if (g !== 0) fragmentFree = mem.readI32(fragmentTable, g * FRAGMENT); else { g = fragmentTop; fragmentTop += 1; }
  const at = fragmentTable + g * FRAGMENT;
  mem.writeI32(at, G_NEXT, 0);
  mem.writeI32(at, G_X, x); mem.writeI32(at, G_Y, y); mem.writeI32(at, G_W, w); mem.writeI32(at, G_H, h);
  mem.writeI32(at, G_BASE, base); mem.writeI32(at, G_FIRST, first); mem.writeI32(at, G_END, end); mem.writeI32(at, G_CUT, 0);
  let last = mem.readI32(n, N_EXTRA);
  if (last === 0) mem.writeI32(n, N_EXTRA, g);
  if (lastFragmentOf === n && last !== 0) last = lastFragment;
  lastFragmentOf = n;
  lastFragment = g;
  if (last === 0) return;
  while (mem.readI32(fragmentTable, last * FRAGMENT) !== 0) last = mem.readI32(fragmentTable, last * FRAGMENT);
  mem.writeI32(fragmentTable, last * FRAGMENT, g);
}
// The fragment just made ends in an ellipsis, or is after one.
export function cutFragment(room: number): void { mem.writeI32(fragmentTable, lastFragment * FRAGMENT + G_CUT, room); }
export function stretchFragment(extra: number): void { mem.writeI32(fragmentTable + lastFragment * FRAGMENT, G_CUT, -1 - extra); }
// The nodes moved: the chain is found from the node again.
export function forgetLastFragment(): void { lastFragmentOf = 0; }
export function freeFragments(n: number): void {
  const first = mem.readI32(n, N_EXTRA);
  if (first === 0) return;
  let last = first;
  while (mem.readI32(fragmentTable, last * FRAGMENT) !== 0) last = mem.readI32(fragmentTable, last * FRAGMENT);
  mem.writeI32(fragmentTable, last * FRAGMENT, fragmentFree);
  fragmentFree = first;
  if (lastFragmentOf === n) lastFragmentOf = 0;
  mem.writeI32(n, N_EXTRA, 0);
}
