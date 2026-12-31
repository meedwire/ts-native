// How far the contents of a box go: whether they stay inside it, what a person can scroll and where a scroll comes to rest.
import { mem } from "native:mem";
import { FRAGMENT, G_CUT, G_H, G_W, G_X, G_Y, fragmentTable } from "./fragments";
import { reserveRegion } from "./memory";
import {
  AUTO, N_BASE, N_LAST, S_DOWN, S_INDENT, S_UP, PAST_MOST, PAST_SHIFT, B_COLUMN, B_ESCAPES, B_KNOWN, B_LETS_OUT, B_ROWS, F_STICKY, N_UP, F_PAN_X, F_PAN_Y, B_INK, L_FILTERED, L_MOVED, L_OUTLINE, L_SHADOW, S_GLOW, RARE_ALIGN, RARE_MARGINS, RARE_PADS, RARE_SNAP, S_BL, S_BT, S_PAINT, S_RARE, rareOf, F_ABSOLUTE, F_ATOMIC, F_CLIPS, F_COLUMN, F_FIXED, F_FLEX, F_REVERSE, F_HOLDS_ABSOLUTE, F_INLINE, F_NONE, MARGIN, nodeTable, N_BITS, N_CONTAINER, N_EXTRA, N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX,
  S_BB, S_BR, S_FLAGS, S_IB, S_IL, S_IR, S_IT, S_MB, S_ML, S_MR, S_MT, marginTable, resolve, resolveFixed, styleOf,
} from "./tables";
import { dotsLength, TEXT, T_LETTERS, T_WIDTH, textLength, textTable } from "./text";

// How far out of N, in units, something in it is painted, shadows and the overhang of letters to the sides apart: out of view by more than that, it is passed over whole. ANYWHERE is for what
// a transform, a filter or a box around N places. Kept in the node until its layout changes.
export const ANYWHERE = 1023 * PX;
export function goesPast(n: number): number { return (mem.readI32(n, N_BITS) & B_LETS_OUT) !== 0 ? ANYWHERE : past(n); }
export function staysInside(n: number): boolean { return goesPast(n) === 0; }
// Where the boxes are, whoever places them.
function past(n: number): number {
  const bits = mem.readI32(n, N_BITS);
  if ((bits & B_KNOWN) !== 0) return ((bits >>> PAST_SHIFT) & PAST_MOST) * PX;
  const s = styleOf(n), clips = (mem.readI32(s, S_FLAGS) & F_CLIPS) !== 0 && (bits & B_LETS_OUT) === 0, by = clips ? 0 : Math.min(ANYWHERE, Math.ceil(pastBox(n) / PX) * PX);
  const ink = (mem.readI32(s, S_PAINT) & (L_SHADOW | L_OUTLINE)) !== 0 || (!clips && (mem.readI32(s, S_GLOW) !== 0 || inkInside(n)));
  mem.writeI32(n, N_BITS, (bits & ~((PAST_MOST << PAST_SHIFT) | B_INK)) | B_KNOWN | ((by / PX) << PAST_SHIFT) | (ink ? B_INK : 0));
  return by;
}
// Whether the children of N go down one after the other, with little out of any of them. In a list, those in view are then together: the paint goes to the first and stops at the last.
export const SPILL = 64 * PX;
export function goesDown(n: number): boolean {
  const bits = mem.readI32(n, N_BITS), end = n + mem.readI32(n, N_SPAN) * NODE;
  if ((bits & B_ROWS) !== 0) return (bits & B_COLUMN) !== 0;
  let column = true, top = -2147483648, bottom = top;
  for (let c = n + NODE; c < end && column; c += mem.readI32(c, N_SPAN) * NODE) {
    if (!hasBox(c)) continue;
    const s = styleOf(c), y = mem.readI32(c, N_Y), last = y + mem.readI32(c, N_H);
    column = y >= top && last >= bottom && (mem.readI32(s, S_FLAGS) & (F_ABSOLUTE | F_FIXED | F_STICKY | F_INLINE)) === 0 && (mem.readI32(s, S_PAINT) & (L_MOVED | L_FILTERED)) === 0 && goesPast(c) <= SPILL;
    top = y;
    bottom = last;
  }
  mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) & ~B_COLUMN) | B_ROWS | (column ? B_COLUMN : 0));
  return column;
}
function hasBox(n: number): boolean { return (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) === 0 && mem.readI32(n, N_W) !== AUTO; }
// The child of a column the last search ended at. Only a place to start from: any child of N will do.
const NEARS = 256;
const nearTable = reserveRegion(NEARS * 4);
// The first child of N, whose children go down, that ends below `top`; the end of N if there is none.
export function firstBelow(n: number, top: number): number {
  const end = n + mem.readI32(n, N_SPAN) * NODE, at = nearTable + (((n - nodeTable) / NODE) & (NEARS - 1)) * 4, last = nodeTable + mem.readI32(at, 0);
  let c = last > n && last < end && last - mem.readI32(last, N_UP) * NODE === n ? last : n + NODE;
  for (let before = c; before > n + NODE;) {
    before -= NODE;
    while (before - mem.readI32(before, N_UP) * NODE !== n) before -= mem.readI32(before, N_UP) * NODE;
    if (!hasBox(before)) continue;
    if (mem.readI32(before, N_Y) + mem.readI32(before, N_H) <= top) break;
    c = before;
  }
  while (c < end && (!hasBox(c) || mem.readI32(c, N_Y) + mem.readI32(c, N_H) <= top)) c += mem.readI32(c, N_SPAN) * NODE;
  if (c < end) mem.writeI32(at, 0, c - nodeTable);
  return c;
}
// Whether something in N, that has all of its boxes inside, paints a shadow or an outline, which may go out of it.
function inkInside(n: number): boolean {
  const end = n + mem.readI32(n, N_SPAN) * NODE;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) if ((mem.readI32(c, N_BITS) & B_INK) !== 0) return true;
  return false;
}
// Whether N, that clips, has nothing to cut.
export function cutsNothing(n: number): boolean { return mem.readI32(styleOf(n), S_GLOW) === 0 && fitsInside(n) && !inkInside(n); }
function fitsInside(n: number): boolean { return pastBox(n) === 0; }
function pastBox(n: number): number {
  const s = styleOf(n), w = mem.readI32(n, N_W), h = mem.readI32(n, N_H), text = mem.readI32(n, N_TEXT), end = n + mem.readI32(n, N_SPAN) * NODE;
  let most = 0;
  if (text !== 0 && (mem.readI32(s, S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE) {
    const record = textTable + text * TEXT, base = mem.readI32(n, N_BASE);
    if (mem.readI32(n, N_EXTRA) === 0 && base !== AUTO) {
      const wide = resolveFixed(mem.readI32(s, S_IL)) + mem.readI32(s, S_INDENT) + textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s);
      most = Math.max(most, Math.max(mem.readI32(s, S_UP) - base, base + mem.readI32(s, S_DOWN) - h), Math.ceil(wide) - w + resolveFixed(mem.readI32(s, S_BR)));
    }
    for (let g = mem.readI32(n, N_EXTRA); g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT)) {
      const at = fragmentTable + g * FRAGMENT, room = mem.readI32(at, G_CUT), x = mem.readI32(at, G_X), wide = room === 0 || room < -1 ? mem.readI32(at, G_W) : room + dotsLength(s);
      most = Math.max(most, -x, room >= 0 ? Math.ceil(x + wide) - w : 0, mem.readI32(at, G_Y) + mem.readI32(at, G_H) - h);
    }
  }
  for (let c = n + NODE; c < end && most < ANYWHERE; c += mem.readI32(c, N_SPAN) * NODE) {
    if (!hasBox(c)) continue;
    const x = mem.readI32(c, N_X), y = mem.readI32(c, N_Y), out = Math.max(-x, -y, x + mem.readI32(c, N_W) - w, y + mem.readI32(c, N_H) - h);
    most = (mem.readI32(styleOf(c), S_PAINT) & (L_MOVED | L_FILTERED)) !== 0 ? ANYWHERE : Math.max(most, out + past(c));
  }
  return most;
}


// The end of the contents of `n` along an axis (N_X or N_Y), from its border box. HOLDS: absolute boxes inside move with it.
// WHOLE: `n` is the box that scrolls, whose padding and whose children's margins count too.
function contentEnd(n: number, axis: number, holds: boolean, whole: boolean): number {
  const s = styleOf(n), across = axis === N_X, size = across ? N_W : N_H, end = n + mem.readI32(n, N_SPAN) * NODE, text = mem.readI32(n, N_TEXT);
  let flow = 0, far = 0;
  if (text !== 0 && (mem.readI32(s, S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE && mem.readI32(n, N_LAST) !== AUTO) {
    const record = textTable + text * TEXT;
    if (!across) flow = mem.readI32(n, N_LAST) + mem.readI32(s, S_DOWN);
    else if (mem.readI32(n, N_EXTRA) === 0) flow = resolveFixed(mem.readI32(s, S_IL)) + textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s);
    for (let g = mem.readI32(n, N_EXTRA); g !== 0 && across; g = mem.readI32(fragmentTable, g * FRAGMENT)) flow = Math.max(flow, mem.readI32(fragmentTable, g * FRAGMENT + G_X) + mem.readI32(fragmentTable, g * FRAGMENT + G_W));
  }
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c), flags = mem.readI32(cs, S_FLAGS), out = (flags & F_ABSOLUTE) !== 0;
    if ((flags & (F_NONE | F_FIXED)) !== 0 || (out && !holds) || mem.readI32(c, N_W) === AUTO) continue;
    const at = mem.readI32(c, axis), last = at + mem.readI32(c, size);
    if (out) far = Math.max(far, last); else flow = Math.max(flow, whole ? last + endMargin(c, cs, across) : last);
    if ((flags & F_CLIPS) === 0 && !staysInside(c)) far = Math.max(far, at + contentEnd(c, axis, holds || (flags & F_HOLDS_ABSOLUTE) !== 0, false));
  }
  if (whole && flow > 0) flow += resolveFixed(mem.readI32(s, across ? S_IR : S_IB)) - resolveFixed(mem.readI32(s, across ? S_BR : S_BB));
  return Math.max(flow, far);
}
function endMargin(n: number, s: number, across: boolean): number {
  const container = mem.readI32(n, N_CONTAINER), own = resolve(mem.readI32(s, across ? S_MR : S_MB), container === AUTO ? 0 : container), margin = own === AUTO ? 0 : own;
  if (across || (mem.readI32(n, N_BITS) & B_ESCAPES) === 0) return margin;
  const at = marginTable + mem.readI32(n, N_EXTRA) * MARGIN;
  return Math.max(margin, mem.readI32(at, 8)) + Math.min(margin, mem.readI32(at, 12));
}
// Where they begin, for a box laid out from its end.
function contentStart(n: number, axis: number, holds: boolean, whole: boolean): number {
  const s = styleOf(n), across = axis === N_X, end = n + mem.readI32(n, N_SPAN) * NODE, inset = whole ? resolveFixed(mem.readI32(s, across ? S_IL : S_IT)) : 0;
  let flow = inset, far = inset;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c), flags = mem.readI32(cs, S_FLAGS), out = (flags & F_ABSOLUTE) !== 0;
    if ((flags & (F_NONE | F_FIXED)) !== 0 || (out && !holds) || mem.readI32(c, N_W) === AUTO) continue;
    const at = mem.readI32(c, axis);
    if (out) far = Math.min(far, at); else flow = Math.min(flow, whole ? at - startMargin(c, cs, across) : at);
    if ((flags & F_CLIPS) === 0 && !staysInside(c)) far = Math.min(far, at + contentStart(c, axis, holds || (flags & F_HOLDS_ABSOLUTE) !== 0, false));
  }
  return Math.min(whole ? flow - inset + resolveFixed(mem.readI32(s, across ? S_BL : S_BT)) : flow, far);
}
function startMargin(n: number, s: number, across: boolean): number {
  const container = mem.readI32(n, N_CONTAINER), own = resolve(mem.readI32(s, across ? S_ML : S_MT), container === AUTO ? 0 : container);
  return own === AUTO ? 0 : own;
}
// Whether `n` lays out its contents from the end of an axis (`column-reverse`, `row-reverse`): it opens there, and they go further only the other way, to places below 0.
export function startsAtEnd(n: number, axis: number): boolean {
  const flags = mem.readI32(styleOf(n), S_FLAGS);
  return (flags & (F_FLEX | F_REVERSE)) === (F_FLEX | F_REVERSE) && ((flags & F_COLUMN) !== 0) === (axis === N_Y);
}
// The closest place to `to` that a scroll of `n` can have.
export function withinRoom(n: number, axis: number, to: number): number {
  if (startsAtEnd(n, axis)) return to >= 0 ? 0 : Math.max(to, -scrollRoom(n, axis));
  return to <= 0 ? 0 : Math.min(to, scrollRoom(n, axis));
}
// How far the contents of `n` can move, in units. A whole number of px, as in Chrome.
export function scrollRoom(n: number, axis: number): number {
  const s = styleOf(n), across = axis === N_X, holds = (mem.readI32(s, S_FLAGS) & F_HOLDS_ABSOLUTE) !== 0;
  if (startsAtEnd(n, axis)) return roomOf(resolveFixed(mem.readI32(s, across ? S_BL : S_BT)) - contentStart(n, axis, holds, true));
  return roomOf(contentEnd(n, axis, holds, true) - mem.readI32(n, across ? N_W : N_H) + resolveFixed(mem.readI32(s, across ? S_BR : S_BB)));
}
// The same for the page, in a window of `size`.
export function pageRoom(root: number, axis: number, size: number): number { return roomOf(Math.max(contentEnd(root, axis, true, true), mem.readI32(root, axis === N_X ? N_W : N_H)) - size); }
function roomOf(over: number): number { return over < PX / 2 ? 0 : Math.round(over / PX) * PX; }

// The same as `scrollRoom` along both axes, kept until the next layout: a frame asks for it only to paint the bars.
const ROOM = 12, ROOMS = 1024;
const roomTable = reserveRegion(ROOM * ROOMS);
let roomCount = 0;
export let roomAcross = 0, roomAlong = 0;
export function forgetRooms(): void { roomCount = 0; }
export function readRoom(n: number): void {
  const node = n - nodeTable;
  let at = roomTable, i = 0;
  while (i < roomCount && mem.readI32(at, 0) !== node) { i += 1; at += ROOM; }
  if (i === roomCount) {
    if (roomCount === ROOMS) { roomCount = 0; at = roomTable; }
    roomCount += 1;
    mem.writeI32(at, 0, node);
    mem.writeI32(at, 4, scrollRoom(n, N_X));
    mem.writeI32(at, 8, scrollRoom(n, N_Y));
  }
  roomAcross = mem.readI32(at, 4);
  roomAlong = mem.readI32(at, 8);
}

// Whether a scroll of `n` along an axis comes to rest only at the places its contents ask for.
export function snaps(n: number, axis: number): boolean { const s = styleOf(n); return mem.readI32(s, S_RARE) !== 0 && (mem.readI32(rareOf(s), RARE_SNAP) & (axis === N_X ? 1 : 2)) !== 0; }
// The place closest to `at`, or `at` itself when nothing asks for one, or it is only wanted near one.
let snapFrom = 0, snapTo = 0, snapLeast = 0, snapMost = 0, snapWanted = 0, snapBest = 0, snapFound = false;
export function snapPoint(n: number, axis: number, at: number): number {
  const s = styleOf(n), r = rareOf(s), across = axis === N_X, size = mem.readI32(n, across ? N_W : N_H), side = across ? 3 : 0;
  const start = resolveFixed(mem.readI32(s, across ? S_BL : S_BT)), end = size - resolveFixed(mem.readI32(s, across ? S_BR : S_BB)), port = end - start;
  snapFrom = start + resolve(mem.readI32(r, RARE_PADS + side * 4), port);
  snapTo = end - resolve(mem.readI32(r, RARE_PADS + (across ? 1 : 2) * 4), port);
  const room = scrollRoom(n, axis), back = startsAtEnd(n, axis);
  snapLeast = back ? -room : 0;
  snapMost = back ? 0 : room;
  snapWanted = at;
  snapFound = false;
  findPoints(n, axis, 0);
  return !snapFound || ((mem.readI32(r, RARE_SNAP) & 4) !== 0 && Math.abs(snapBest - at) > port / 3) ? at : snapBest;
}
function findPoints(n: number, axis: number, from: number): void {
  const across = axis === N_X, end = n + mem.readI32(n, N_SPAN) * NODE;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const s = styleOf(c), flags = mem.readI32(s, S_FLAGS), size = mem.readI32(c, across ? N_W : N_H);
    if ((flags & (F_NONE | F_FIXED)) !== 0 || mem.readI32(c, N_W) === AUTO) continue;
    const at = from + mem.readI32(c, axis);
    if (mem.readI32(s, S_RARE) !== 0) {
      const r = rareOf(s), align = (mem.readI32(r, RARE_ALIGN) >> (across ? 4 : 0)) & 15;
      const first = at - mem.readI32(r, RARE_MARGINS + (across ? 3 : 0) * 4), last = at + size + mem.readI32(r, RARE_MARGINS + (across ? 1 : 2) * 4);
      if (align !== 0) {
        const wanted = align === 1 ? first - snapFrom : align === 3 ? last - snapTo : Math.round((first + last - snapFrom - snapTo) / 2), point = Math.max(snapLeast, Math.min(snapMost, wanted));
        if (!snapFound || Math.abs(point - snapWanted) < Math.abs(snapBest - snapWanted)) snapBest = point;
        snapFound = true;
      }
    }
    if ((flags & (F_PAN_X | F_PAN_Y)) === 0) findPoints(c, axis, at);
  }
}
