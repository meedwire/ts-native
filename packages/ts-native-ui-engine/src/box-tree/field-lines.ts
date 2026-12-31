// Where the text of a field is: its paragraphs (a textarea has one text node for each) and the lines they are seen in.
import { mem } from "native:mem";
import { fieldShows } from "./compose";
import { G_END, G_FIRST, G_H, G_NEXT, G_W, G_X, G_Y, FRAGMENT, fragmentTable } from "./fragments";
import { alignShift } from "./layout";
import { N_CONTAINER, N_EXTRA, N_H, N_TEXT, N_W, S_INDENT, S_IL, S_IR, resolve, styleOf } from "./tables";
import { P_END, PIECE, TEXT, T_FIRST, T_LETTERS, T_PIECES, T_WIDTH, measureText, newText, pieceTable, textContent, textLength, textTable } from "./text";
import type { Place } from "./tree";

let ruler = 0;
// How far, in units, the text of a field goes up to a part of it.
export function wide(place: Place, address: number, text: string): number {
  if (text.length === 0) return 0;
  const own = place.inside.style;
  if (ruler === 0) ruler = newText();
  measureText(ruler, fieldShows(place.element!, text).text, own.face, own.white);
  const at = textTable + ruler * TEXT;
  return textLength(mem.readI32(at, T_WIDTH), mem.readI32(at, T_LETTERS), styleOf(address));
}

// The last value split, so that frames that change nothing split nothing.
let splitValue = "", splitParts: string[] = [""];
export function paragraphsOf(value: string): string[] {
  if (value !== splitValue) { splitValue = value; splitParts = value.split("\n"); }
  return splitParts;
}

// A line as it is seen: where in the value it starts and ends, and where it is inside its paragraph.
export interface Line {
  start: number;
  end: number;
  // It ends where the width cut it, not at a break.
  soft: boolean;
  x: number;
  top: number;
  width: number;
  height: number;
}
// The units of a string up to an offset in bytes, as the pieces of a text count.
function unitsAt(text: string, bytes: number): number {
  let seen = 0, units = 0;
  for (const letter of text) {
    if (seen >= bytes) break;
    seen += letter.byteLength;
    units += letter.length;
  }
  return units;
}
// The lines of one paragraph, that starts at `from` in the value, in the node that shows it.
export function linesOf(node: number, paragraph: string, from: number): Line[] {
  const lines: Line[] = [], s = styleOf(node), text = mem.readI32(node, N_TEXT), record = textTable + text * TEXT, count = mem.readI32(record, T_PIECES);
  let g = mem.readI32(node, N_EXTRA);
  // An empty paragraph has one line, even where the hint it shows wraps over several.
  if (g === 0 || paragraph.length === 0) {
    const container = mem.readI32(node, N_CONTAINER), left = resolve(mem.readI32(s, S_IL), container), right = resolve(mem.readI32(s, S_IR), container), indent = mem.readI32(s, S_INDENT);
    const width = paragraph.length === 0 || count === 0 ? 0 : textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s);
    lines.push({ start: from, end: from + paragraph.length, soft: false, x: left + indent + alignShift(s, mem.readI32(node, N_W) - left - right - indent - width, true), top: 0, width, height: g === 0 ? mem.readI32(node, N_H) : mem.readI32(fragmentTable + g * FRAGMENT, G_H) });
    return lines;
  }
  const pieces = pieceTable + mem.readI32(record, T_FIRST) * PIECE, shown = textContent[text]!;
  let start = 0;
  for (; g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT + G_NEXT)) {
    const at = fragmentTable + g * FRAGMENT, end = mem.readI32(at, G_END), last = mem.readI32(at, G_NEXT) === 0;
    const stop = last ? paragraph.length : Math.min(paragraph.length, unitsAt(shown, mem.readI32(pieces, (end - 1) * PIECE + P_END)));
    lines.push({ start: from + start, end: from + stop, soft: !last, x: mem.readI32(at, G_X), top: mem.readI32(at, G_Y), width: mem.readI32(at, G_W), height: mem.readI32(at, G_H) });
    start = stop;
  }
  return lines;
}
// Where the caret is, in units from the left of the paragraph, on one of its lines.
export function across(place: Place, node: number, paragraph: string, from: number, line: Line, index: number): number {
  return line.x + wide(place, node, paragraph.slice(line.start - from, index - from));
}
// The index of the line closest to `wanted` units from the left of the paragraph.
export function closest(place: Place, node: number, paragraph: string, from: number, line: Line, wanted: number): number {
  const text = paragraph.slice(line.start - from, line.end - from);
  let at = 0, near = Math.abs(wanted - line.x), index = 0;
  for (const letter of text) {
    at += letter.length;
    const away = Math.abs(line.x + wide(place, node, text.slice(0, at)) - wanted);
    if (away > near) break;
    near = away;
    index = at;
  }
  return line.start + index;
}
