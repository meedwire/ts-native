// The box tree as numeric tables outside the heap. Lengths are integers in units of 1/64 px, as those of the
// browser (LayoutUnit): what does not fit is cut, and what is shared out is rounded so that the parts add up to the whole. Only the size of a
// font and the space between its letters are finer (FINE).
//
// NODE (64 bytes, in document order; a subtree is a contiguous range). SPAN counts the nodes of the subtree and UP is the
// distance to the parent, so moving a subtree needs no fixes inside it. X and Y are relative to the parent's border box,
// W and H are the border box. CONTAINER is the content width of the parent, the base of percentages in the edges. AUTO is
// the natural height for the width W. EXTRA is the first fragment of a text or inline box, or the margin entry of a block.
//
// STYLE (shared by every element with the same computed style). A length word is even for units * 2 and odd for an entry
// of the expression table (anything with a percentage). Widths and heights already include padding and border.
import { Map } from "native:map";
import { mem } from "native:mem";
import { roundTo } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "./memory";

export const PX = 64, FINE = 1024;
export const NODE = 64;
export const N_STYLE = 0, N_SPAN = 4, N_UP = 8, N_TEXT = 12, N_MIN = 16, N_MAX = 20, N_X = 24, N_Y = 28;
export const N_W = 32, N_H = 36, N_BASE = 40, N_LAST = 44, N_EXTRA = 48, N_CONTAINER = 52, N_AUTO = 56, N_BITS = 60;

// Node bits. STALE: the subtree must be laid out. SIZES: min/max-content are valid. USED: the parent read them. FORCED: the
// height was given, not natural. THROUGH: the margins of an empty block meet. ESCAPES: margins of children leave the box.
// FREE: nothing inside depends on the height. PERCENT: a child depends on it. OUTSIDE: the subtree has absolute or fixed boxes. ELEMENT: not a bare text.
// SHARED: the text record belongs to an image of a block. KNOWN: PAST is valid, the px that something in the subtree is painted out of
// the box, but for the INK of a shadow or an outline, that something in it has. SCROLLS: the contents are moved by a scroller. LEAVING: the app no longer has it, and it is there until its animation ends.
// MOVED: it was kept from another place, and does not have the style of where it is yet.
// LETS_OUT: something in it is placed by a box around it, so it neither moves nor is cut with this one. ROWS: COLUMN is valid, and it says that
// the children go down one after the other, with little out of any of them: those in view are together. LEARNED: what is kept until the layout changes.
export const B_STALE = 1, B_SIZES = 2, B_USED = 4, B_FORCED = 8, B_FREE = 16, B_THROUGH = 32, B_ESCAPES = 64;
export const B_BREAK = 128, B_PERCENT = 256, B_OUTSIDE = 512, B_ELEMENT = 1024, B_SHARED = 2048, B_KNOWN = 4096, B_SCROLLS = 16384, B_LEAVING = 32768, B_MOVED = 65536, B_INK = 131072;
// TOP: a modal <dialog>, what is behind it, or the open list of a <select>: laid out in the window and painted after the page (`modals.ts`, `select.ts`).
// LENDS: out of the flow, and its width still counts in what holds it, so that a <select> is as wide with its list open as with it shut.
export const B_TOP = 8192, B_LENDS = 1 << 31;
export const B_LETS_OUT = 262144, B_ROWS = 524288, B_COLUMN = 1048576, B_LEARNED = B_KNOWN | B_ROWS;
export const PAST_SHIFT = 21, PAST_MOST = 1023;

export const STYLE = 264;
export const S_FLAGS = 0, S_ALIGN = 4, S_W = 8, S_H = 12, S_MIN_W = 16, S_MAX_W = 20, S_MIN_H = 24, S_MAX_H = 28, S_BASIS = 32;
export const S_MT = 36, S_MR = 40, S_MB = 44, S_ML = 48, S_IT = 52, S_IR = 56, S_IB = 60, S_IL = 64;
export const S_BT = 68, S_BR = 72, S_BB = 76, S_BL = 80, S_TOP = 84, S_RIGHT = 88, S_BOTTOM = 92, S_LEFT = 96;
export const S_ROW_GAP = 100, S_COLUMN_GAP = 104, S_GROW = 108, S_SHRINK = 112, S_RATIO = 116, S_FACE = 120, S_SIZE = 124;
export const S_LINE = 128, S_UP = 132, S_DOWN = 136, S_ASCENT = 140, S_DESCENT = 144, S_X_HALF = 148, S_RAISE = 152, S_SPACING = 156;
export const S_ORDER = 160, S_TEXT_STYLE = 164, S_PAINT = 168, S_INDENT = 172, S_SPLIT = 176;
// What the box paints. LINES: the four border colors. RADII: length words, from the top left. SHADOW: first | count << 24.
export const S_INK = 180, S_FILL = 184, S_LINES = 188, S_RADII = 204, S_GRADIENT = 220, S_SHADOW = 224, S_OPACITY = 228, S_Z = 232, S_MARK = 236, S_TRANSFORM = 240;
// The number of a picture, and how it is fitted to its box (FIT_).
export const S_PICTURE = 244, S_FIT = 248;
// In the place of FIT, that a text does not have: how its lines are. The style (LINED_), and from bit 3 the thickness, in 32nds of a px, 0 = auto; from
// bit 16 how far the underline is from the baseline, in 32nds plus LINED_ZERO, 0 = auto.
export const S_LINED = S_FIT;
export const LINED_DOUBLE = 1, LINED_DOTTED = 2, LINED_DASHED = 3, LINED_WAVY = 4, LINED_ZERO = 4096;
// The number of the record of what few styles have, 0 = none. OUTLINE: width, offset and color of a line around the box, and AUTO: 1 = the
// one of the browser, 2 = dashed, 3 = dotted. AT: where a picture goes in its box, as length words of the room left. BAR: 1 = thin, 2 = none. SNAP: 1 = across,
// 2 = along, 4 = only when close. ALIGN: 1 = start, 2 = center, 3 = end, along and then across in the next 4 bits. PADS, MARGINS: length words, from the
// top. HAS: which of the colors and of the positions there are. GRID: where the template of a grid is in the grid table. PLACE_X, PLACE_Y: the two lines of
// an item, 16 bits each: PLACE_ << PLACE_SHIFT | number, 0 = auto. CLAMP: the lines there may be, 0 = any, | CLAMP_WIDE when one that is too wide ends in an ellipsis.
export const S_RARE = 252;
// The shadows of the text, as in S_SHADOW.
export const S_GLOW = 256, S_FILTER = 260;
export const RARE_WIDTH = 0, RARE_OFFSET = 4, RARE_LINE = 8, RARE_AUTO = 12, RARE_CARET = 16, RARE_AT_X = 20, RARE_AT_Y = 24, RARE_THUMB = 28, RARE_TRACK = 32, RARE_BAR = 36;
export const RARE_SNAP = 40, RARE_ALIGN = 44, RARE_PADS = 48, RARE_MARGINS = 64, RARE_HAS = 80, RARE_GRID = 84, RARE_PLACE_X = 88, RARE_PLACE_Y = 92, RARE_CLAMP = 96, RARE_NATURAL = 100;
// TOUCH: the axes `touch-action` keeps a finger from scrolling (`pointers.ts`).
export const RARE_TOUCH = 104;
// The size of a box that has one of its own: NATURAL across, TALL down, that only a textarea has.
export const RARE_TALL = 108;
export const PLACE_LINE = 1, PLACE_BACK = 2, PLACE_SPAN = 3, PLACE_PAST = 4, PLACE_SHIFT = 13;
export const CLAMP_WIDE = 65536, CLAMP_LINES = 65535;
export const HAS_CARET = 1, HAS_AT = 2, HAS_BAR = 4;
// `overscroll-behavior`: what the box cannot use of a scroll stays in it.
export const HAS_KEEPS_X = 8, HAS_KEEPS_Y = 16;
// In HAS from this bit, two for each side of the border in two lines: PAIR_DOUBLE, or one dark and one light.
// Above them, the shape of `clip-path` (`shapes.ts`).
export const HAS_SHAPE_AT = 16;
export const HAS_PAIRS_AT = 8, PAIR_DOUBLE = 0, PAIR_GROOVE = 1, PAIR_RIDGE = 2;
// As many as there may be styles: a picture may have its own.
export const RARE = 112, RARES = 16384;
export const FIT_FILL = 0, FIT_CONTAIN = 1, FIT_COVER = 2, FIT_NONE = 3, FIT_DOWN = 4;

// Bits of S_PAINT. FILL, BORDER, SIDES (of different colors), ROUND, SHADOW and GRADIENT are painted by the box; UNDERLINE to
// STRIKE by its text. LAYER: painted after the boxes in the flow, by S_Z. GROUP: a stacking context, or everything inside is
// sorted with the boxes outside. BEHIND: a negative S_Z. HIDDEN: only the box itself. GHOST: no touches. OVAL: the corners are percentages.
export const L_FILL = 1, L_BORDER = 2, L_SIDES = 4, L_ROUND = 8, L_SHADOW = 16, L_GRADIENT = 32, L_UNDERLINE = 64, L_OVERLINE = 128, L_STRIKE = 256;
export const L_LAYER = 512, L_GROUP = 1024, L_HIDDEN = 2048, L_GHOST = 4096, L_BEHIND = 8192, L_OVAL = 16384;
// CHECK, DOT: the mark of a checkbox or a radio, in S_MARK. MOVED: it has a transform.
export const L_CHECK = 32768, L_DOT = 65536, L_MOVED = 131072, L_PICTURE = 262144, L_OUTLINE = 524288;
// From this bit, two for each side of the border: 1 = dashed, 2 = dotted, 3 = in two lines, that HAS says which.
export const L_DASH_AT = 20, L_DASHED = 255 << L_DASH_AT;
// FILTERED: it has steps of a filter to go through; BACKED: what is behind it does.
export const L_FILTERED = 1 << 28, L_BACKED = 1 << 29;
// SHAPED: it is cut by a `clip-path`, with everything in it.
export const L_SHAPED = 1 << 30;
export const L_BOX = L_FILL | L_BORDER | L_SHADOW | L_GRADIENT, L_MARKS = L_UNDERLINE | L_OVERLINE | L_STRIKE;

// Style flags.
export const F_NONE = 1, F_INLINE = 2, F_ATOMIC = 4, F_FLEX = 8, F_COLUMN = 16, F_REVERSE = 32, F_WRAP = 64, F_WRAP_REVERSE = 128;
export const F_ABSOLUTE = 256, F_FIXED = 512, F_RELATIVE = 1024, F_STICKY = 2048, F_ROOT = 4096, F_HOLDS_ABSOLUTE = 8192, F_HOLDS_FIXED = 16384;
export const F_NOWRAP = 32768, F_CLIPS = 65536, F_RATIO_BORDER = 131072, F_TALL_APART = 262144;
// PLAIN_ITEM: as a flex item it has only plain lengths and no automatic margins, ratio or order. PLAIN_LINE: a flex container of a
// single line, in document order, with plain edges and gaps.
export const F_PLAIN_ITEM = 524288, F_PLAIN_LINE = 1048576;
export const F_PERCENT_EDGES = 2097152, F_MIDDLE = 4194304, F_BOTTOM_BASELINE = 8388608;
// The person moves the contents across or along.
export const F_PAN_X = 16777216, F_PAN_Y = 33554432;
// CUTS: a line may end in an ellipsis, by RARE_CLAMP. YIELDS: a picture or a field, as wide as RARE_NATURAL where the contents are asked, and that gives
// way to nothing; with KEEPS it does not give way. KEEPS in a text is its width in whole pixels.
export const F_GRID = 67108864, F_CUTS = 134217728, F_YIELDS = 268435456, F_KEEPS = 536870912;
// `line-height: normal`.
export const F_LINE_NORMAL = 1073741824;

// A box of a table (`table-layout.ts`). PART: which one, in the place of the picture that it never is. A table, a group and a row keep the px between
// the cells in ROW_GAP and COLUMN_GAP.
export const F_TABLE = -2147483648, S_PART = S_PICTURE;
// The first two are blocks inside. A cell and a column have there how many rows and columns they go over. 1 is what the picture says of a component of the system.
export const PART_CELL = 2, PART_CAPTION = 3, PART_TABLE = 4, PART_COLUMNS = 5, PART_COLUMN = 6, PART_HEAD = 7, PART_BODY = 8, PART_FOOT = 9, PART_ROW = 10;
// Beside the part: the columns do not ask the cells (`table-layout: fixed`), a caption after the rows, and the cells share their borders
// (`border-collapse: collapse`), with those that the box says in the 16 bits on top: where they are in `gridTable`, by 16 bytes.
export const PART_BITS = 255, FIXED_COLUMNS = 256, CAPTION_BELOW = 512, COLLAPSED = 1024;

// Alignment fields of S_ALIGN, 4 bits each.
export const A_ITEMS = 0, A_SELF = 4, A_JUSTIFY = 8, A_CONTENT = 12, A_TEXT = 16, A_RAISE = 20, A_WHITE = 24, A_JUSTIFY_SELF = 28;
export const A_STRETCH = 0, A_START = 1, A_CENTER = 2, A_END = 3, A_BASELINE = 4, A_AUTO = 5, A_BETWEEN = 6, A_AROUND = 7, A_EVENLY = 8;
// At the end while there is room, at the start when there is not: the text of a field.
export const A_SAFE_END = 9;
export const R_BASELINE = 0, R_SUB = 1, R_SUPER = 2, R_TEXT_TOP = 3, R_TEXT_BOTTOM = 4, R_MIDDLE = 5, R_TOP = 6, R_BOTTOM = 7, R_LENGTH = 8;

// Lengths that are words, not numbers. Everything from AUTO to FIT_CONTENT is below any real length.
export const AUTO = -1073741824, MIN_CONTENT = -1073741823, MAX_CONTENT = -1073741822, FIT_CONTENT = -1073741821;

export const nodeTable = reserveRegion(1 << 26);
const STYLES = 16384;
// The last records are never given to a style (`stylesFull`): a cell that shares its borders is measured with one.
export const LAST_STYLE = STYLES - 1;
export const styleTable = reserveRegion(STYLES * STYLE);
const expressionTable = reserveRegion(1 << 20);
export const rareTable = reserveRegion(RARES * RARE);
// The templates of the grids. FLOW: 1 = by columns, 2 = dense. JUSTIFY: an A_ code. Then an axis for the columns and one for the rows: COUNT tracks,
// REPEAT more that go at AT - 1 as many times as they fit (AT 0 = none; FIT: the empty ones are dropped), AUTO for the tracks outside, all from
// FIRST on. A track is two length words, a factor (negative = not flexible) and the word of the limit of `fit-content()`. The record at 0 is a grid that says nothing.
export const GRID_FLOW = 0, GRID_JUSTIFY = 4, GRID_AREA_COLUMNS = 8, GRID_AREA_ROWS = 12, GRID_COLUMNS = 16, GRID_ROWS = 40, GRID = 64;
export const GRID_COUNT = 0, GRID_AT = 4, GRID_REPEAT = 8, GRID_FIT = 12, GRID_AUTO = 16, GRID_FIRST = 20;
export const GRID_TRACK = 16, GT_MIN = 0, GT_MAX = 4, GT_FR = 8, GT_LIMIT = 12;
const GRID_BYTES = 1 << 20;
export const gridTable = reserveRegion(GRID_BYTES);
// Collapsed margins that leave a box: top positive, top negative, bottom positive, bottom negative.
export const marginTable = reserveRegion(1 << 22);
export const MARGIN = 16;

// Expression entry: units (f32), percentage (f32), first operation, operations. Operations are pairs (code, argument).
const EXPRESSION = 16;
const operationTable = reserveRegion(1 << 20);
const expressionStack = reserveRegion(4096);
let expressionCount = 0, operationCount = 0, styleCount = 1, marginCount = 1, marginFree = 0, rareCount = 1, gridTop = GRID;

export const O_LENGTH = 1, O_NUMBER = 2, O_ADD = 3, O_SUBTRACT = 4, O_MULTIPLY = 5, O_DIVIDE = 6, O_MIN = 7, O_MAX = 8, O_CLAMP = 9, O_ROUND = 10, O_ABS = 11;

// Cuts to whole units. A product that should be whole may be a hair less (0.29em of 100px), which the 32-bit floats of the browser hide;
// the second part is what a factor or percentage kept in 32 bits may have lost.
export function whole(units: number): number { return units < 0 ? -Math.floor(1e-4 - units * 1.0000002) : Math.floor(units * 1.0000002 + 1e-4); }
export function lengthWord(units: number): number { return Number.isInteger(units) ? units * 2 : whole(units) * 2; }

export function addExpression(units: number, percent: number): number {
  const at = expressionTable + expressionCount * EXPRESSION;
  mem.writeF32(at, 0, units);
  mem.writeF32(at, 4, percent);
  mem.writeI32(at, 8, operationCount);
  mem.writeI32(at, 12, 0);
  expressionCount += 1;
  return expressionCount * 2 - 1;
}
// The same sum has the same word.
const sumWords = new Map<string, number>();
export function sumWord(units: number, percent: number): number {
  const key = units + "|" + percent, known = sumWords.get(key);
  if (known !== undefined) return known;
  const word = addExpression(units, percent);
  sumWords.set(key, word);
  return word;
}
// Writes a sum again: the word is of whoever added it, and of nobody else.
export function setExpression(word: number, units: number, percent: number): void {
  const at = expressionTable + (word >> 1) * EXPRESSION;
  mem.writeF32(at, 0, units);
  mem.writeF32(at, 4, percent);
}
// The last expression added takes one more operation. A length operand is the word of another length.
export function addOperation(code: number, argument: number): void {
  const at = expressionTable + (expressionCount - 1) * EXPRESSION;
  mem.writeI32(operationTable, operationCount * 8, code);
  mem.writeF32(operationTable, operationCount * 8 + 4, argument);
  if (code === O_LENGTH) mem.writeI32(operationTable, operationCount * 8 + 4, argument);
  operationCount += 1;
  mem.writeI32(at, 12, mem.readI32(at, 12) + 1);
}

function evaluate(at: number, base: number): number {
  const first = operationTable + mem.readI32(at, 8) * 8, count = mem.readI32(at, 12);
  let depth = 0;
  for (let i = 0; i < count; i++) {
    const o = first + i * 8, code = mem.readI32(o, 0);
    if (code === O_LENGTH) { mem.writeF64(expressionStack, depth * 8, resolve(mem.readI32(o, 4), base)); depth += 1; continue; }
    const argument = mem.readF32(o, 4);
    if (code === O_NUMBER) { mem.writeF64(expressionStack, depth * 8, argument); depth += 1; continue; }
    if (code === O_CLAMP) {
      const low = mem.readF64(expressionStack, depth * 8 - 24), high = mem.readF64(expressionStack, depth * 8 - 8);
      let v = mem.readF64(expressionStack, depth * 8 - 16);
      if (v > high) v = high;
      if (v < low) v = low;
      depth -= 2;
      mem.writeF64(expressionStack, depth * 8 - 8, v);
      continue;
    }
    if (code === O_ABS) { mem.writeF64(expressionStack, depth * 8 - 8, Math.abs(mem.readF64(expressionStack, depth * 8 - 8))); continue; }
    const b = mem.readF64(expressionStack, depth * 8 - 8), a = mem.readF64(expressionStack, depth * 8 - 16);
    let v = a;
    if (code === O_ADD) v = a + b;
    else if (code === O_SUBTRACT) v = a - b;
    else if (code === O_MULTIPLY) v = a * b;
    else if (code === O_DIVIDE) v = b === 0 ? 0 : a / b;
    else if (code === O_MIN) v = b < a ? b : a;
    else if (code === O_MAX) v = b > a ? b : a;
    else if (code === O_ROUND) v = roundTo(a, b, argument);
    depth -= 1;
    mem.writeF64(expressionStack, depth * 8 - 8, v);
  }
  return mem.readF64(expressionStack, 0);
}

function expressionValue(word: number, base: number): number {
  if (base === AUTO) return AUTO;
  const at = expressionTable + (word >> 1) * EXPRESSION, units = mem.readF32(at, 0);
  if (mem.readI32(at, 12) !== 0) return whole(evaluate(at, base) + units);
  return whole(units + base * mem.readF32(at, 4) / 100);
}
// The length of a style word. A percentage of an AUTO base is AUTO.
export function resolve(word: number, base: number): number {
  return (word & 1) === 0 ? word >> 1 : expressionValue(word, base);
}
// The same with every percentage taken as zero (padding and margins of an intrinsic size).
export function resolveFixed(word: number): number { return (word & 1) === 0 ? word >> 1 : expressionValue(word, 0); }

// The percentage of a word that is a plain sum, or -Infinity when it has operations.
export function wordPercent(word: number): number {
  if ((word & 1) === 0) return 0;
  const at = expressionTable + (word >> 1) * EXPRESSION;
  return mem.readI32(at, 12) === 0 ? mem.readF32(at, 4) : -1e10;
}

// A width with nothing known around it: AUTO when it depends on the container, but not for the percentages of its sides alone, that count as nothing.
export function besideSides(s: number, word: number): number {
  if ((word & 1) === 0) return word >> 1;
  const sides = wordPercent(mem.readI32(s, S_IL)) + wordPercent(mem.readI32(s, S_IR));
  return (mem.readI32(s, S_FLAGS) & (F_PERCENT_EDGES | F_RATIO_BORDER)) === F_PERCENT_EDGES && Math.abs(wordPercent(word) - sides) < 0.001 ? resolveFixed(word) : resolve(word, AUTO);
}

// With no room left the last record is given again: wrong looks for a moment, and nothing written over other tables.
const spareStyles: number[] = [];
export function newStyle(): number {
  const spare = spareStyles.pop();
  if (spare !== undefined) { mem.fill(styleTable + spare * STYLE, 0, STYLE); return spare; }
  if (styleCount < STYLES) styleCount += 1;
  return styleCount - 1;
}
// A record nothing shows any more.
export function freeStyle(id: number): void { if (id > 0) spareStyles.push(id); }
export function newRare(): number {
  if (rareCount < RARES) rareCount += 1;
  return rareCount - 1;
}
// The same template has the same record.
const gridRecords = new Map<string, number>();
export function knownGrid(key: string): number { return gridRecords.get(key) ?? -1; }
export function newGrid(key: string, tracks: number): number {
  const at = gridTop, bytes = GRID + tracks * GRID_TRACK;
  if (at + bytes > GRID_BYTES) return 0;
  gridTop += bytes;
  gridRecords.set(key, at);
  return at;
}
export function rareOf(style: number): number { return rareTable + mem.readI32(style, S_RARE) * RARE; }
// The axes a box keeps its scroll on: HAS_KEEPS_X, HAS_KEEPS_Y.
export function keptScroll(style: number): number { return mem.readI32(style, S_RARE) === 0 ? 0 : mem.readI32(rareOf(style), RARE_HAS) & (HAS_KEEPS_X | HAS_KEEPS_Y); }
export function styleCountOf(): number { return styleCount; }
export function newMargins(): number {
  if (marginFree === 0) { marginCount += 1; return marginCount - 1; }
  const entry = marginFree;
  marginFree = mem.readI32(marginTable, entry * MARGIN);
  mem.fill(marginTable + entry * MARGIN, 0, MARGIN);
  return entry;
}
export function freeMargins(entry: number): void {
  mem.writeI32(marginTable, entry * MARGIN, marginFree);
  marginFree = entry;
}
// Forgets every style, for whoever composes everything again.
let resets = 0;
// How many times so far: a record kept from before the last one is gone.
export function styleResets(): number { return resets; }
export function resetStyles(): void {
  resets += 1;
  mem.fill(styleTable, 0, styleCount * STYLE);
  mem.fill(expressionTable, 0, expressionCount * EXPRESSION + EXPRESSION);
  sumWords.clear();
  mem.fill(rareTable, 0, rareCount * RARE);
  rareCount = 1;
  mem.fill(gridTable, 0, gridTop);
  gridRecords.clear();
  gridTop = GRID;
  spareStyles.length = 0;
  styleCount = 1;
  expressionCount = 0;
  operationCount = 0;
}
export function stylesFull(): boolean { return styleCount > 16000 || rareCount > RARES - 96 || expressionCount > 60000 || operationCount > 120000 || gridTop > GRID_BYTES - 65536; }
export function styleOf(node: number): number { return styleTable + mem.readI32(node, N_STYLE) * STYLE; }
export function field(style: number, shift: number): number { return (mem.readI32(style, S_ALIGN) >> shift) & 15; }

export function clampSize(v: number, min: number, max: number): number {
  const w = max >= 0 && v > max ? max : v;
  return w < min ? min : w;
}
