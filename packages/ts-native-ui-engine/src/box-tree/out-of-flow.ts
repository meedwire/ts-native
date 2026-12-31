// Boxes out of the flow, after everything around them has its size, and positions on the page.
import { mem } from "native:mem";
import { clipsContents, edgedWidth, naturalHeight, overEnds, prepare, ratioHeight, ratioWidth, resolveTall, settle, settleStyled, shrinkWidth, tables, usedWidth } from "./layout";
import {
  A_JUSTIFY_SELF, GRID_JUSTIFY, RARE_GRID, gridTable, rareOf,
  A_AROUND, A_AUTO, A_CENTER, A_END, A_EVENLY, A_ITEMS, A_JUSTIFY, A_SELF, AUTO, B_LETS_OUT, B_OUTSIDE, B_TOP, F_ABSOLUTE, F_TABLE, F_COLUMN, F_FIXED, F_FLEX, F_GRID, F_HOLDS_ABSOLUTE, F_HOLDS_FIXED, F_ATOMIC, F_INLINE, F_NONE, F_REVERSE, F_WRAP_REVERSE,
  F_STICKY, FIT_CONTENT, MARGIN, N_BITS, N_EXTRA, N_H, N_SPAN, N_UP, N_W, N_X, N_Y, NODE, S_BB, S_BL, S_BOTTOM, S_BR, S_BT, S_FLAGS, S_H, S_IB, S_IL, S_IR, S_IT,
  S_LEFT, S_MAX_H, S_MB, S_MIN_H, S_ML, S_MR, S_MT, S_RATIO, S_RIGHT, S_TOP, S_W,
  clampSize, field, marginTable, resolve, resolveFixed, styleOf,
} from "./tables";
import { forgetInk } from "./restyle";

// Lays out a tree in a viewport.
export function layoutTree(root: number, width: number, height: number): void {
  const s = styleOf(root);
  prepare(root, s, width);
  settleStyled(root, s, width, height);
  mem.writeI32(root, N_X, 0);
  mem.writeI32(root, N_Y, 0);
  if ((mem.readI32(root, N_BITS) & B_OUTSIDE) !== 0) layoutOutside(root, width, height);
}

export function layoutOutside(root: number, width: number, height: number): void {
  const end = root + mem.readI32(root, N_SPAN) * NODE;
  let n = root;
  while (n < end) {
    const s = styleOf(n), flags = mem.readI32(s, S_FLAGS), bits = mem.readI32(n, N_BITS);
    if ((flags & F_NONE) !== 0) { n += mem.readI32(n, N_SPAN) * NODE; continue; }
    // Those inside it that go out of it come next, and say so again.
    if ((bits & B_LETS_OUT) !== 0) mem.writeI32(n, N_BITS, bits & ~B_LETS_OUT);
    if ((flags & (F_ABSOLUTE | F_FIXED)) !== 0) placeOutside(root, n, s, flags, width, height);
    n += (mem.readI32(n, N_BITS) & B_OUTSIDE) !== 0 ? NODE : mem.readI32(n, N_SPAN) * NODE;
  }
}

// The open list of a <select> is placed by who opened it (`select.ts`): under its <select> or over it.
// It works out again where the box around it is from the one it goes by: handing it `x` and `y` made the arithmetic of everyone slower.
export type ListPlace = (root: number, n: number, s: number) => void;
let listNode = 0, listPlace: ListPlace | undefined;
export function anchorList(node: number, by?: ListPlace): void { listNode = node; listPlace = by; }
// The nodes from `first` to `end` are given back: a list that was open among them is not any more.
export function forgetList(first: number, end: number): void { if (listNode >= first && listNode < end) listNode = 0; }

function placeOutside(root: number, n: number, s: number, flags: number, viewWidth: number, viewHeight: number): void {
  const holds = (flags & F_FIXED) !== 0 ? F_HOLDS_FIXED : F_HOLDS_ABSOLUTE, modal = (mem.readI32(n, N_BITS) & B_TOP) !== 0, parent = n - mem.readI32(n, N_UP) * NODE;
  // From the corner of the padding box of the containing block to the parent.
  let x = 0, y = 0, width = viewWidth, height = viewHeight, c = parent;
  const wasX = mem.readI32(n, N_X), wasY = mem.readI32(n, N_Y), wasW = mem.readI32(n, N_W), wasH = mem.readI32(n, N_H);
  // A modal goes by the window, whatever holds it.
  while (c !== root && (modal || (mem.readI32(styleOf(c), S_FLAGS) & holds) === 0)) {
    x += mem.readI32(c, N_X);
    y += mem.readI32(c, N_Y);
    mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_LETS_OUT);
    c -= mem.readI32(c, N_UP) * NODE;
  }
  if (n === listNode && listPlace !== undefined) { listPlace(root, n, s); return; }
  const hs = tables !== undefined && (mem.readI32(styleOf(c), S_FLAGS) & F_TABLE) !== 0 ? tables.dressed(c, true) : styleOf(c);
  if ((mem.readI32(hs, S_FLAGS) & holds) !== 0) {
    const bl = resolveFixed(mem.readI32(hs, S_BL)), bt = resolveFixed(mem.readI32(hs, S_BT));
    x -= bl;
    y -= bt;
    width = mem.readI32(c, N_W) - bl - resolveFixed(mem.readI32(hs, S_BR));
    height = mem.readI32(c, N_H) - bt - resolveFixed(mem.readI32(hs, S_BB));
  }
  prepare(n, s, width);
  const left = resolve(mem.readI32(s, S_LEFT), width), right = resolve(mem.readI32(s, S_RIGHT), width), top = resolve(mem.readI32(s, S_TOP), height), bottom = resolve(mem.readI32(s, S_BOTTOM), height);
  const ml = resolve(mem.readI32(s, S_ML), width), mr = resolve(mem.readI32(s, S_MR), width), mt = resolve(mem.readI32(s, S_MT), width), mb = resolve(mem.readI32(s, S_MB), width);
  const sides = nonAuto(ml) + nonAuto(mr), ends = nonAuto(mt) + nonAuto(mb), room = width - nonAuto(left) - nonAuto(right) - sides;
  const min = resolveTall(n, s, mem.readI32(s, S_MIN_H), height), max = resolveTall(n, s, mem.readI32(s, S_MAX_H), height), ratio = mem.readF32(s, S_RATIO) > 0;
  let h = resolveTall(n, s, mem.readI32(s, S_H), height), w = usedWidth(n, mem.readI32(s, S_W), width, room);
  // Only `auto` goes from one side to the other: `fit-content` is as high as what is in it.
  const across = h === AUTO && top !== AUTO && bottom !== AUTO, high = h;
  if (across) h = height - top - bottom - ends;
  if (w === AUTO) {
    if (left !== AUTO && right !== AUTO) w = room;
    else if (ratio && h > FIT_CONTENT) w = ratioWidth(s, h);
    else w = shrinkWidth(n, room);
  } else if (ratio && high <= FIT_CONTENT && !across) h = ratioHeight(s, w);
  w = edgedWidth(n, s, w, width, room);
  if (h <= FIT_CONTENT) {
    const natural = naturalHeight(n, w), fitted = overEnds(n, s, clampSize(natural, min, max));
    h = settle(n, w, fitted === natural ? AUTO : fitted);
  } else {
    h = overEnds(n, s, clampSize(h, min, max));
    settle(n, w, h);
  }
  let atX = 0, atY = 0;
  if (left !== AUTO) {
    atX = left + nonAuto(ml);
    if (right !== AUTO && (ml === AUTO || mr === AUTO)) {
      const free = width - left - right - w - sides;
      if (free > 0) atX += ml === AUTO ? (mr === AUTO ? free >> 1 : free) : 0;
    }
  } else if (right !== AUTO) atX = width - right - w - nonAuto(mr);
  else atX = x + staticX(n, parent, w, sides) + nonAuto(ml);
  if (top !== AUTO) {
    atY = top + nonAuto(mt);
    if (bottom !== AUTO && (mt === AUTO || mb === AUTO)) {
      const free = height - top - bottom - h - ends;
      if (free > 0) atY += mt === AUTO ? (mb === AUTO ? free >> 1 : free) : 0;
    }
  } else if (bottom !== AUTO) atY = height - bottom - h - nonAuto(mb);
  else atY = y + staticY(n, parent, h, ends) + nonAuto(mt);
  mem.writeI32(n, N_X, atX - x);
  mem.writeI32(n, N_Y, atY - y);
  if (atX - x !== wasX || atY - y !== wasY || w !== wasW || h !== wasH) forgetInk(parent, root);
}
function nonAuto(v: number): number { return v === AUTO ? 0 : v; }

// The static position, in the parent. Inside a flex container it is that of an only item.
function staticX(n: number, parent: number, w: number, margins: number): number {
  const s = styleOf(parent), flags = mem.readI32(s, S_FLAGS), at = mem.readI32(marginTable, mem.readI32(n, N_EXTRA) * MARGIN);
  if ((flags & (F_FLEX | F_GRID)) === 0) return at - lineOffset(parent, N_X);
  const free = mem.readI32(parent, N_W) - resolveFixed(mem.readI32(s, S_IL)) - resolveFixed(mem.readI32(s, S_IR)) - w - margins;
  if ((flags & F_GRID) !== 0) {
    const own = field(styleOf(n), A_JUSTIFY_SELF);
    return at + aligned(own === A_AUTO ? mem.readI32(gridTable + mem.readI32(rareOf(s), RARE_GRID), GRID_JUSTIFY) : own, free, false);
  }
  return at + ((flags & F_COLUMN) !== 0 ? aligned(crossAlign(n, s), free, (flags & F_WRAP_REVERSE) !== 0) : aligned(field(s, A_JUSTIFY), free, (flags & F_REVERSE) !== 0));
}
function staticY(n: number, parent: number, h: number, margins: number): number {
  const s = styleOf(parent), flags = mem.readI32(s, S_FLAGS), at = mem.readI32(marginTable, mem.readI32(n, N_EXTRA) * MARGIN + 4);
  if ((flags & (F_FLEX | F_GRID)) === 0) return at - lineOffset(parent, N_Y);
  const free = mem.readI32(parent, N_H) - resolveFixed(mem.readI32(s, S_IT)) - resolveFixed(mem.readI32(s, S_IB)) - h - margins;
  return at + ((flags & F_COLUMN) !== 0 ? aligned(field(s, A_JUSTIFY), free, (flags & F_REVERSE) !== 0) : aligned(crossAlign(n, s), free, (flags & F_WRAP_REVERSE) !== 0));
}
function crossAlign(n: number, s: number): number {
  const own = field(styleOf(n), A_SELF);
  return own === A_AUTO ? field(s, A_ITEMS) : own;
}
// BACK: the axis starts at the other side.
function aligned(how: number, free: number, back: boolean): number {
  return how === A_CENTER || how === A_AROUND || how === A_EVENLY ? free >> 1 : (how === A_END) !== back ? free : 0;
}
// From the block that holds the lines to an inline parent.
function lineOffset(parent: number, axis: number): number {
  let c = parent, v = 0;
  while ((mem.readI32(styleOf(c), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE) { v += mem.readI32(c, axis); c -= mem.readI32(c, N_UP) * NODE; }
  return v;
}

// Position on the page of a box: N_X or N_Y added up, plus what `sticky` moves with no scrolling.
export function pagePosition(root: number, n: number, axis: number): number {
  let c = n, v = 0;
  while (c !== root) {
    v += mem.readI32(c, axis);
    if (axis === N_Y && (mem.readI32(styleOf(c), S_FLAGS) & F_STICKY) !== 0) v += stickyShift(root, c, 0);
    c -= mem.readI32(c, N_UP) * NODE;
  }
  return v + mem.readI32(root, axis);
}
// How far a sticky box moves down when its scroller is at `scroll`.
export function stickyShift(root: number, n: number, scroll: number): number {
  const s = styleOf(n), parent = n - mem.readI32(n, N_UP) * NODE;
  let c = parent, y = mem.readI32(n, N_Y);
  while (c !== root && !clipsContents(styleOf(c))) { y += mem.readI32(c, N_Y); c -= mem.readI32(c, N_UP) * NODE; }
  const ss = styleOf(c), bt = resolveFixed(mem.readI32(ss, S_BT)), view = mem.readI32(c, N_H) - bt - resolveFixed(mem.readI32(ss, S_BB));
  const top = resolve(mem.readI32(s, S_TOP), view), bottom = resolve(mem.readI32(s, S_BOTTOM), view), h = mem.readI32(n, N_H), seen = y - bt - scroll;
  const ps = styleOf(parent);
  if (top !== AUTO && seen < top) {
    const most = mem.readI32(parent, N_H) - resolveFixed(mem.readI32(ps, S_IB)) - nonAuto(resolveFixed(mem.readI32(s, S_MB))) - mem.readI32(n, N_Y) - h, wanted = top - seen;
    return wanted < most ? wanted : most > 0 ? most : 0;
  }
  if (bottom !== AUTO && seen + h > view - bottom) {
    const most = mem.readI32(n, N_Y) - resolveFixed(mem.readI32(ps, S_IT)) - nonAuto(resolveFixed(mem.readI32(s, S_MT))), wanted = seen + h - view + bottom;
    return -(wanted < most ? wanted : most > 0 ? most : 0);
  }
  return 0;
}
