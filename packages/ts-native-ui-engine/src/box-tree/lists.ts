// The rows of a long list that exist: those in view and a few around them. A box before them and one after them stand for the rest.
import { mem } from "native:mem";
import type { UIComponentNode, UIListContent } from "@meedwire/ts-native-ui";
import { heightOf, listHeights, listOffset, listWindow, measureRow, rowAt, type ListHeights } from "./list-heights";
import { spacerStyle } from "./styles";
import { F_NONE, F_PLAIN_ITEM, F_ROOT, PX, S_FLAGS, S_H, STYLE, lengthWord, styleTable } from "./tables";

export interface ListRows {
  content: UIListContent;
  // Height of each row in px, a guess until it was laid out.
  heights: ListHeights;
  // The rows from START to END exist.
  start: number;
  end: number;
  // The styles of the two boxes, and the space between rows in px.
  before: number;
  after: number;
  gap: number;
  // Width the heights are for, in units; 0 = none was measured.
  width: number;
  // Where the view was, from the first row, in px.
  top: number;
  // The rows that are written already: the others are not looked for.
  was: number;
  wasEnd: number;
  // Whether each of those is one element: its place among them is then its number.
  single: boolean;
  // What gives each of them: asked once, the list gives the same for the same row.
  given: (UIComponentNode | undefined)[];
}
// The tables hold lengths up to a million px.
const TALLEST = 1000000;

export function openRows(content: UIListContent, old: ListRows | undefined, screen: number): ListRows {
  const keys = content.rowKeys, guess = content.rowEstimate, count = keys.length;
  const out: ListRows = {
    content, heights: listHeights(keys, guess, old?.heights), start: 0, end: Math.min(count, Math.ceil(screen / guess) + 1),
    before: old === undefined ? spacerStyle() : old.before, after: old === undefined ? spacerStyle() : old.after, gap: old === undefined ? 0 : old.gap, width: old === undefined ? 0 : old.width, top: old === undefined ? 0 : old.top,
    was: 0, wasEnd: count, single: true, given: [],
  };
  if (old !== undefined && old.end > old.start) {
    // The same rows as before, wherever they are now.
    const first = keys.indexOf(old.content.rowKeys[old.start] ?? ""), start = first >= 0 ? first : old.start, rows = old.end - old.start;
    out.end = Math.min(count, start + rows);
    out.start = Math.max(0, out.end - rows);
  }
  writeSpacers(out);
  return out;
}
// After every style was forgotten.
export function newSpacers(rows: ListRows): void { rows.before = spacerStyle(); rows.after = spacerStyle(); }
export function writeSpacers(rows: ListRows): boolean {
  const { heights, start, end } = rows, before = listOffset(heights, start), after = listOffset(heights, heights.keys.length) - listOffset(heights, end);
  const first = writeSpacer(rows.before, before - rows.gap), last = writeSpacer(rows.after, after - rows.gap);
  return first || last;
}
function writeSpacer(style: number, height: number): boolean {
  const s = styleTable + style * STYLE, word = height > 0 ? lengthWord(Math.min(height, TALLEST) * PX) : 0;
  if (mem.readI32(s, S_H) === word) return false;
  mem.writeI32(s, S_H, word);
  mem.writeI32(s, S_FLAGS, word > 0 ? F_ROOT | F_PLAIN_ITEM : F_NONE);
  return true;
}

// The heights are of another width: all of them are guesses again.
export function forgetHeights(rows: ListRows): void { rows.heights = listHeights(rows.content.rowKeys, rows.content.rowEstimate); }
export function measured(rows: ListRows, row: number, height: number): void {
  const heights = rows.heights;
  if (heights.measured[row] !== true || Math.abs(heightOf(heights, row) - height) >= 0.0005) measureRow(heights, row, height);
}
// The first row in view whose height is known, and how far into it the view starts: what stays where it is while the heights around it change.
export interface RowAnchor { row: number; inset: number }
export function anchorAt(rows: ListRows, top: number, view: number): RowAnchor | undefined {
  const heights = rows.heights, count = heights.keys.length;
  if (top <= 0 || top >= listOffset(heights, count)) return undefined;
  const first = rowAt(heights, top, false);
  for (let row = first; row < count; row++) {
    const from = listOffset(heights, row);
    if (from >= top + view) break;
    if (heights.measured[row] === true) return { row, inset: top - from };
  }
  return { row: first, inset: top - listOffset(heights, first) };
}
export function anchored(rows: ListRows, anchor: RowAnchor): number {
  const from = listOffset(rows.heights, anchor.row);
  return from + Math.min(anchor.inset, listOffset(rows.heights, anchor.row + 1) - from);
}

export interface RowRange { start: number; end: number; more: boolean }
// The rows that have to be there for a view from `top`, `height` tall (px), that moves by `way`. Those in view come at once; half a view
// ahead comes little by little, AHEAD rows at a time, so that no frame has more to do than another.
export function rowsFor(rows: ListRows, top: number, height: number, way: number, ahead: number): RowRange {
  const seen = listWindow(rows.heights, top, height, 0), wide = listWindow(rows.heights, top, height, height / 2), far = listWindow(rows.heights, top, height, height);
  let start = rows.start, end = rows.end;
  if (seen.start >= end || seen.end <= start) { start = seen.start; end = seen.end; }
  start = Math.max(Math.min(start, seen.start), far.start);
  end = Math.min(Math.max(end, seen.end), far.end);
  const more = start < rows.start || end > rows.end ? 0 : ahead;
  if (end < wide.end && (way >= 0 || start <= wide.start)) end = Math.min(wide.end, end + more);
  else if (start > wide.start) start = Math.max(wide.start, start - more);
  return { start, end, more: end < wide.end || start > wide.start };
}
