// Goes over the boxes of a table: the sections, the rows and the cells, with the boxes that belong in a part that nobody wrote.
import { mem } from "native:mem";
import { runEmpty, runEnd } from "./layout";
import {
  F_ABSOLUTE, F_FIXED, F_INLINE, F_NONE, F_TABLE, N_SPAN, N_TEXT, NODE, PART_BITS, PART_CAPTION, PART_CELL, PART_COLUMN, PART_COLUMNS, PART_FOOT, PART_HEAD, PART_ROW, PART_TABLE, S_FLAGS, S_PART, styleOf,
} from "./tables";

export function partOf(c: number): number {
  const s = styleOf(c);
  if ((mem.readI32(s, S_FLAGS) & F_TABLE) === 0) return 0;
  const part = mem.readI32(s, S_PART) & PART_BITS;
  return part === PART_TABLE ? 0 : part;
}
export function after(c: number): number { return c + mem.readI32(c, N_SPAN) * NODE; }
// From `c` on, the first child that takes a place.
export function solid(c: number, stop: number): number {
  let n = c;
  while (n < stop) {
    const flags = mem.readI32(styleOf(n), S_FLAGS);
    if ((flags & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0 || isColumn(n)) n = after(n);
    else if ((flags & F_INLINE) !== 0 && runEmpty(n, stop)) n = runEnd(n, stop);
    else return n;
  }
  return stop;
}
// The boxes that belong in a part that nobody wrote go together in one: rows until the next group, cells until the next row, anything until the next cell.
export function togetherUntil(c: number, stop: number, least: number, most: number): number {
  let n = c;
  while (n < stop) { const part = partOf(n); if (part >= least && part <= most) return n; n = after(n); }
  return stop;
}
export function rowEnd(c: number, stop: number): number { return partOf(c) === PART_ROW ? after(c) : togetherUntil(c, stop, PART_ROW, PART_ROW); }
export function cellEnd(c: number, stop: number): number { return partOf(c) === PART_CELL ? after(c) : togetherUntil(c, stop, PART_CELL, PART_CELL); }
export function isColumn(n: number): boolean { const part = partOf(n); return part === PART_COLUMN || part === PART_COLUMNS; }
export function isGroup(part: number): boolean { return part >= PART_HEAD && part <= PART_FOOT; }

// Whether it is a row or a group with a text and nothing else.
export function isText(n: number): boolean { return partOf(n) !== 0 && mem.readI32(n, N_TEXT) !== 0; }
export function firstPart(n: number, part: number): number {
  for (let c = n + NODE, end = after(n); c < end; c = after(c)) if (partOf(c) === part) return c;
  return 0;
}
export function sectionEnd(c: number, stop: number): number { const part = partOf(c); return isGroup(part) || part === PART_CAPTION ? after(c) : togetherUntil(c, stop, PART_CAPTION, PART_FOOT); }
export function hasRows(c: number, stop: number): boolean { return !isGroup(partOf(c)) || isText(c) || solid(c + NODE, stop) < stop; }
