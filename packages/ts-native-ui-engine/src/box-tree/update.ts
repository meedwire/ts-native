// Lays out again only what a change reaches. A box whose contents changed is laid out in the same width; if nothing its parent
// read of it came out different, the rest of the page is already right.
import { mem } from "native:mem";
import { layoutOutside, layoutTree } from "./out-of-flow";
import { naturalHeight, settle, sizes, tables } from "./layout";
import {
  AUTO, B_ESCAPES, B_FORCED, B_LEARNED, B_OUTSIDE, B_PERCENT, B_SIZES, B_STALE, B_THROUGH, B_USED, F_ABSOLUTE, F_ATOMIC, F_FIXED, F_INLINE, F_TABLE, MARGIN, N_AUTO, N_BASE, N_BITS, N_EXTRA, N_H,
  N_LAST, N_MAX, N_MIN, N_UP, N_W, NODE, S_FLAGS, marginTable, styleOf,
} from "./tables";

// The box whose lines or children `n` is part of: itself, unless it is a plain inline.
function laidOutWith(n: number): number {
  let c = n;
  while ((mem.readI32(styleOf(c), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE) c -= mem.readI32(c, N_UP) * NODE;
  return c;
}
function escaped(n: number, bits: number, at: number): number {
  return (bits & B_ESCAPES) === 0 ? 0 : mem.readI32(marginTable, mem.readI32(n, N_EXTRA) * MARGIN + at);
}
// Lays out `n` where it is. Returns whether its parent has to be laid out too.
export function reaches(n: number): boolean {
  const bits = mem.readI32(n, N_BITS), w = mem.readI32(n, N_W), h = mem.readI32(n, N_H), natural = mem.readI32(n, N_AUTO);
  const least = mem.readI32(n, N_MIN), most = mem.readI32(n, N_MAX), first = mem.readI32(n, N_BASE), last = mem.readI32(n, N_LAST);
  const m0 = escaped(n, bits, 0), m1 = escaped(n, bits, 4), m2 = escaped(n, bits, 8), m3 = escaped(n, bits, 12);
  mem.writeI32(n, N_BITS, (bits | B_STALE) & ~(B_SIZES | B_USED));
  if ((bits & (B_SIZES | B_USED)) === (B_SIZES | B_USED)) {
    sizes(n);
    if (mem.readI32(n, N_MIN) !== least || mem.readI32(n, N_MAX) !== most) return true;
  }
  if (w === AUTO) return true;
  if ((bits & B_FORCED) === 0) {
    if (settle(n, w, AUTO) !== h) return true;
  } else {
    if (natural !== AUTO && naturalHeight(n, w) !== natural) return true;
    settle(n, w, h);
  }
  const now = mem.readI32(n, N_BITS);
  return mem.readI32(n, N_BASE) !== first || mem.readI32(n, N_LAST) !== last || ((now ^ bits) & (B_THROUGH | B_PERCENT)) !== 0
    || escaped(n, now, 0) !== m0 || escaped(n, now, 4) !== m1 || escaped(n, now, 8) !== m2 || escaped(n, now, 12) !== m3;
}

// The contents of `n` changed. Returns the topmost box that was laid out again.
export function layoutChange(root: number, n: number, width: number, height: number): number {
  let c = laidOutWith(n);
  while (c !== root && (tables !== undefined && (mem.readI32(styleOf(c), S_FLAGS) & F_TABLE) !== 0 ? tables.reaches(c) : reaches(c))) {
    mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_STALE);
    if ((mem.readI32(styleOf(c), S_FLAGS) & (F_ABSOLUTE | F_FIXED)) !== 0) break;
    c = laidOutWith(c - mem.readI32(c, N_UP) * NODE);
  }
  if (c === root) {
    mem.writeI32(root, N_BITS, (mem.readI32(root, N_BITS) | B_STALE) & ~(B_SIZES | B_USED));
    layoutTree(root, width, height);
  } else if ((mem.readI32(root, N_BITS) & B_OUTSIDE) !== 0) layoutOutside(root, width, height);
  for (let p = c; ; p -= mem.readI32(p, N_UP) * NODE) {
    mem.writeI32(p, N_BITS, mem.readI32(p, N_BITS) & ~B_LEARNED);
    if (p === root) break;
  }
  return c;
}
