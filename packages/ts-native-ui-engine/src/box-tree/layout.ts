// The layout of every box. Sizes, blocks, lines and flex call one another, and modules cannot import in a circle, so they are
// sections of one file.
import { mem } from "native:mem";
import { FRAGMENT, G_BASE, G_NEXT, G_Y, cutFragment, stretchFragment, fragmentTable, freeFragments, newFragment, scratch, scratchMark, scratchReset, scratchTake } from "./fragments";
import {
  GI_ALIGN, GI_ASCENT, GI_BARE, GI_COLUMN, GI_COLUMNS, GI_FLOOR, GI_JUSTIFY, GI_LEAST, GI_MB, GI_ML, GI_MOST, GI_MR, GI_MT, GI_NODE, GI_ORDER, GI_ROW, GI_ROWS, GI_SHIM, GI_SMALL,
  GI_SOLID, GI_WIDTH, GRID_ITEM, TRACK, TR_ASCENT, TR_AT, areaSize, columnCount, columnsBefore, liveTracks, openTracks, placeAcross, placeItems, placeTracks, repeatTimes, rowCount,
  rowsBefore, sizeTracks, templateCount, tracksSize,
} from "./grid-tracks";
import {
  A_JUSTIFY_SELF, F_GRID, GRID_AREA_COLUMNS, GRID_AREA_ROWS, GRID_AUTO, GRID_COLUMNS, GRID_COUNT, GRID_FIRST, GRID_FLOW, GRID_JUSTIFY, GRID_REPEAT, GRID_ROWS, GRID_TRACK, GT_MAX, GT_MIN,
  CLAMP_LINES, CLAMP_WIDE, F_CUTS, F_KEEPS, F_LINE_NORMAL, F_YIELDS, RARE_CLAMP, RARE_NATURAL, RARE_TALL, RARE_GRID, RARE_PLACE_X, RARE_PLACE_Y, S_PICTURE, gridTable, rareOf,
  AUTO, A_AROUND, A_AUTO, A_BASELINE, A_BETWEEN, A_CENTER, A_CONTENT, A_END, A_EVENLY, A_ITEMS, A_JUSTIFY, A_RAISE, A_SAFE_END, A_SELF, A_START, A_STRETCH,
  A_TEXT, B_BREAK, B_ELEMENT, B_LENDS, B_ESCAPES, B_FORCED, B_FREE, B_LEARNED, B_OUTSIDE, B_PERCENT, B_SIZES, B_STALE, B_THROUGH, B_USED, FIT_CONTENT, F_ABSOLUTE, F_ATOMIC,
  F_BOTTOM_BASELINE, F_CLIPS, F_COLUMN, F_FIXED, F_FLEX, F_INLINE, F_MIDDLE, F_NONE, F_NOWRAP, F_PERCENT_EDGES, F_PLAIN_ITEM, F_PLAIN_LINE, F_RATIO_BORDER, F_RELATIVE, F_TALL_APART,
  F_REVERSE, F_ROOT, F_WRAP, F_WRAP_REVERSE, MARGIN, MAX_CONTENT, MIN_CONTENT, NODE, N_AUTO, N_BASE, N_BITS, N_CONTAINER, N_EXTRA, N_H, N_LAST,
  N_MAX, N_MIN, N_SPAN, N_TEXT, N_UP, N_W, N_X, N_Y, R_BASELINE, R_BOTTOM, R_MIDDLE, R_TEXT_BOTTOM, R_TEXT_TOP, R_TOP, S_ASCENT, S_BASIS, S_BOTTOM, S_BT,
  S_COLUMN_GAP, S_DESCENT, S_DOWN, S_FLAGS, S_GROW, S_H, S_IB, S_IL, S_INDENT, S_IR, S_IT, S_LEFT, S_LINE, S_MAX_H, S_MAX_W, S_MB, S_MIN_H, S_MIN_W,
  S_ML, S_MR, S_MT, S_ORDER, S_RAISE, S_RATIO, S_RIGHT, S_ROW_GAP, S_SHRINK, S_TOP, S_UP, S_W, S_X_HALF, A_WHITE, clampSize, field, marginTable, newMargins,
  F_TABLE, PART_BITS, PART_CAPTION, PX, S_PART, besideSides, nodeTable, resolve, resolveFixed, styleOf, styleTable, whole,
} from "./tables";
import { HOLE } from "./pictures";
import {
  CUT_ANY, CUT_WORD, GLUED, PIECE, P_LETTERS, P_SPACE, P_WIDTH, lettersOf, spaceOf, spacesOf, WHITE_KIND, WHITE_PRE, WHITE_PRE_WRAP, TEXT, TEXT_BREAKS, TEXT_LENT, lentBetween, lentLine, lentTall, lentUp, TEXT_LEADS, T_BITS, T_FIRST, T_LEAD, T_LETTERS, T_PIECES, T_WIDTH, pieceTable,
  dotsLength, textLength, textTable, widestWord,
} from "./text";

// Intrinsic sizes and used widths. N_MIN and N_MAX are the min-content and max-content widths of the border box from the
// contents alone; what the element's own width, min-width and max-width do to them is `contribution`.

// The height of a component of the system that has none of its own, the 150 px of an <iframe>.
const HOLE_TALL = 150 * PX;

export function sizes(n: number): void {
  const bits = mem.readI32(n, N_BITS);
  if ((bits & B_SIZES) !== 0) {
    if ((bits & B_USED) === 0) mem.writeI32(n, N_BITS, bits | B_USED);
    return;
  }
  const s = styleOf(n), flags = mem.readI32(s, S_FLAGS), text = mem.readI32(n, N_TEXT);
  const insets = fixedSides(s), framed = frames !== undefined && frames.hide(n);
  let least = 0, most = 0;
  if ((flags & F_YIELDS) !== 0) {
    most = mem.readI32(rareOf(s), RARE_NATURAL);
    if ((flags & F_KEEPS) !== 0) least = most;
  }
  else if (text !== 0) {
    const record = textTable + text * TEXT, gaps = (flags & F_TABLE) !== 0 && tables !== undefined ? tables.around(s) : 0;
    most = textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s) + gaps;
    if ((flags & F_NOWRAP) === 0) least = widestWord(record, s) + gaps;
    else {
      if ((flags & F_KEEPS) !== 0) most = Math.ceil(most / PX) * PX;
      least = most;
    }
  } else if ((flags & F_GRID) !== 0) {
    gridSizes(n, s);
    least = gridLeast;
    most = gridMost;
  } else if ((flags & F_TABLE) !== 0 && tables !== undefined && tables.sizes(n, s)) {
    least = tables.least;
    most = tables.most;
  } else {
    const end = n + mem.readI32(n, N_SPAN) * NODE, flex = (flags & F_FLEX) !== 0, sum = flex && (flags & F_COLUMN) === 0;
    const gap = sum ? resolveFixed(mem.readI32(s, S_COLUMN_GAP)) : 0;
    let c = n + NODE, count = 0;
    while (c < end) {
      const cs = styleOf(c), cf = mem.readI32(cs, S_FLAGS);
      if ((cf & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0 && ((cf & F_NONE) !== 0 || (mem.readI32(c, N_BITS) & B_LENDS) === 0)) { c += mem.readI32(c, N_SPAN) * NODE; continue; }
      if ((cf & F_INLINE) !== 0 && !flex) {
        inlineSizes(n, s, c, end, true);
        if (widestLine > least) least = widestLine;
        c = inlineSizes(n, s, c, end, false);
        if (widestLine > most) most = widestLine;
        continue;
      }
      const edges = fixedMargins(cs);
      let low = contribution(c, cs, true), high = contribution(c, cs, false);
      if (sum && mem.readI32(cs, S_BASIS) !== AUTO * 2) { low = withBasis(c, cs, low); high = withBasis(c, cs, high); }
      low += edges;
      high += edges;
      if (sum) {
        most += high;
        if ((flags & F_WRAP) !== 0) { if (low > least) least = low; } else least += low;
        count += 1;
      } else {
        if (low > least) least = low;
        if (high > most) most = high;
      }
      c += mem.readI32(c, N_SPAN) * NODE;
    }
    if (count > 1) {
      most += gap * (count - 1);
      if ((flags & F_WRAP) === 0) least += gap * (count - 1);
    }
  }
  mem.writeI32(n, N_MIN, (least > 0 ? least : 0) + insets);
  mem.writeI32(n, N_MAX, (most > 0 ? most : 0) + insets);
  mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_SIZES | B_USED);
  if (framed) frames?.widen(n, insets);
}

// What an item asks of its row when it says `flex-basis`: no more than it when it does not grow, no less when it does not shrink, within its limits.
function withBasis(c: number, cs: number, asked: number): number {
  const basis = resolve(mem.readI32(cs, S_BASIS), AUTO), v = basis > FIT_CONTENT && mem.readF32(cs, asked > basis ? S_GROW : S_SHRINK) === 0 ? basis : asked;
  if (v === asked) return v;
  const min = usedWidth(c, mem.readI32(cs, S_MIN_W), AUTO, 0), max = usedWidth(c, mem.readI32(cs, S_MAX_W), AUTO, 0);
  let least = min;
  if (min === AUTO) {
    sizes(c);
    least = clipsContents(cs) ? 0 : Math.min(asked, mem.readI32(c, (mem.readI32(cs, S_FLAGS) & F_YIELDS) !== 0 ? N_MAX : N_MIN));
  }
  return Math.max(max >= 0 && v > max ? max : v, fixedSides(cs), least);
}

function fixedSides(s: number): number { return resolveFixed(mem.readI32(s, S_IL)) + resolveFixed(mem.readI32(s, S_IR)); }
export function fixedMargins(s: number): number {
  const left = resolveFixed(mem.readI32(s, S_ML)), right = resolveFixed(mem.readI32(s, S_MR));
  return (left === AUTO ? 0 : left) + (right === AUTO ? 0 : right);
}

// What a box asks of the intrinsic size of its parent. A percentage behaves as auto.
export function contribution(n: number, s: number, least: boolean): number {
  const said = mem.readI32(s, S_W);
  let w = (said & 1) === 0 ? said >> 1 : besideSides(s, said);
  const from = w === MIN_CONTENT || (least && w !== MAX_CONTENT) ? N_MIN : N_MAX;
  if (w <= FIT_CONTENT && mem.readF32(s, S_RATIO) > 0) {
    // The percentages of its sides are of a width that is still to be known.
    const container = mem.readI32(n, N_CONTAINER);
    mem.writeI32(n, N_CONTAINER, AUTO);
    if (resolveTall(n, s, mem.readI32(s, S_H), AUTO) > FIT_CONTENT) w = widthByRatio(n, s, AUTO, 0, AUTO);
    else { sizes(n); w = byLimits(n, s, mem.readI32(n, from), AUTO); }
    mem.writeI32(n, N_CONTAINER, container);
  }
  if (w <= FIT_CONTENT) {
    sizes(n);
    w = mem.readI32(n, from);
  } else if (least && (mem.readI32(s, S_FLAGS) & F_YIELDS) !== 0) w = 0;
  else if (tables !== undefined) w = withBeyond(n, w, false);
  w = clampSize(w, usedWidth(n, mem.readI32(s, S_MIN_W), AUTO, 0), usedWidth(n, mem.readI32(s, S_MAX_W), AUTO, 0));
  const edges = fixedSides(s);
  return w < edges ? edges : w;
}

// A size said for `n`, with the part of its borders that is not in it: a table that shares them only knows them with its cells. Apart from where the
// sizes are read, that is for every box.
function withBeyond(n: number, v: number, tall: boolean): number { return tables === undefined ? v : v + tables.beyond(n, tall); }
// A height word of `n`. Percentages in the vertical edges are of the container's width, not of its height, so a box with them (TALL_APART) keeps them
// out of its height words; also a table whose borders are not in them.
export function resolveTall(n: number, s: number, word: number, base: number): number {
  const v = resolve(word, base);
  if (v <= FIT_CONTENT || (mem.readI32(s, S_FLAGS) & F_TALL_APART) === 0) return v;
  if ((mem.readI32(s, S_FLAGS) & F_TABLE) !== 0) return withBeyond(n, v + tallEdges(n, s), true);
  return v + tallEdges(n, s);
}
// Padding and border of two sides of a box, with the percentages of its container.
function padsOf(n: number, a: number, b: number): number {
  const container = mem.readI32(n, N_CONTAINER), width = container === AUTO ? 0 : container;
  return resolve(a, width) + resolve(b, width);
}
function tallEdges(n: number, s: number): number { return padsOf(n, mem.readI32(s, S_IT), mem.readI32(s, S_IB)); }
function wideEdges(n: number, s: number): number { return padsOf(n, mem.readI32(s, S_IL), mem.readI32(s, S_IR)); }

// The part of the sides of a box that is in percentages. Its intrinsic sizes leave it out: it is only known with the width of the container.
function percentSides(n: number): number {
  const s = styleOf(n);
  return (mem.readI32(s, S_FLAGS) & F_PERCENT_EDGES) === 0 ? 0 : wideEdges(n, s) - fixedSides(s);
}
// A width word as a number; keywords read the intrinsic sizes. AUTO stays AUTO.
export function usedWidth(n: number, word: number, base: number, available: number): number {
  const v = resolve(word, base);
  if (v === AUTO) return base === AUTO && word !== AUTO * 2 ? besideSides(styleOf(n), word) : v;
  if (v > FIT_CONTENT) return tables === undefined ? v : withBeyond(n, v, false);
  sizes(n);
  const sides = base === AUTO ? 0 : percentSides(n), least = mem.readI32(n, N_MIN) + sides, most = mem.readI32(n, N_MAX) + sides;
  if (v === MIN_CONTENT) return least;
  if (v === MAX_CONTENT || most < available) return most;
  return available > least ? available : least;
}
export function shrinkWidth(n: number, available: number): number {
  sizes(n);
  const sides = percentSides(n), least = mem.readI32(n, N_MIN) + sides, most = mem.readI32(n, N_MAX) + sides;
  if (most < available) return most;
  return available > least ? available : least;
}

export function ratioWidth(n: number, s: number, h: number): number {
  const ratio = mem.readF32(s, S_RATIO);
  return (mem.readI32(s, S_FLAGS) & F_RATIO_BORDER) !== 0 ? whole(h * ratio) : whole((h - tallEdges(n, s)) * ratio) + wideEdges(n, s);
}
export function ratioHeight(n: number, s: number, w: number): number {
  const ratio = mem.readF32(s, S_RATIO);
  return (mem.readI32(s, S_FLAGS) & F_RATIO_BORDER) !== 0 ? whole(w / ratio) : whole((w - wideEdges(n, s)) / ratio) + tallEdges(n, s);
}
// A width within what the limits of the height say of it through the ratio.
function byLimits(n: number, s: number, w: number, base: number): number {
  const min = resolveTall(n, s, mem.readI32(s, S_MIN_H), base), max = resolveTall(n, s, mem.readI32(s, S_MAX_H), base);
  return min <= 0 && max < 0 ? w : clampSize(w, min > 0 ? ratioWidth(n, s, min) : AUTO, max >= 0 ? ratioWidth(n, s, max) : AUTO);
}
// The width of a box with a ratio that does not say one. Its height gives it, or else it is as wide as `w` (AUTO = as its contents) and a picture as
// itself; one with only its proportions takes all there is. BASE: of the percentages of the height.
export function widthByRatio(n: number, s: number, w: number, available: number, base: number): number {
  const h = resolveTall(n, s, mem.readI32(s, S_H), base), picture = (mem.readI32(s, S_FLAGS) & F_YIELDS) !== 0;
  if (h > FIT_CONTENT) {
    const v = ratioWidth(n, s, clampSize(h, resolveTall(n, s, mem.readI32(s, S_MIN_H), base), resolveTall(n, s, mem.readI32(s, S_MAX_H), base)));
    if (picture || clipsContents(s) || mem.readI32(s, S_MIN_W) >> 1 !== AUTO) return v;
    sizes(n);
    return Math.max(v, mem.readI32(n, N_MIN));
  }
  if (picture) { sizes(n); return byLimits(n, s, mem.readI32(rareOf(s), RARE_NATURAL) > 0 ? mem.readI32(n, N_MAX) + percentSides(n) : available, base); }
  return byLimits(n, s, w === AUTO ? shrinkWidth(n, available) : w, base);
}
export function clipsContents(s: number): boolean { return (mem.readI32(s, S_FLAGS) & F_CLIPS) !== 0; }

// Block layout and the entry point of every box. The inside of a box is a function of its width and its height (a number, or
// AUTO for the natural one): when neither changed and nothing in it is stale, `settle` returns at once.

// The parent's content width, the base of percentages in padding and border.
export function prepare(n: number, s: number, width: number): void {
  if (mem.readI32(n, N_CONTAINER) === width) return;
  mem.writeI32(n, N_CONTAINER, width);
  if ((mem.readI32(s, S_FLAGS) & F_PERCENT_EDGES) !== 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_STALE);
}

// The natural height for a width. It may leave the inside arranged for another height, so `settle` has to follow.
export function naturalHeight(n: number, w: number): number {
  if ((mem.readI32(n, N_BITS) & B_STALE) === 0 && mem.readI32(n, N_W) === w && mem.readI32(n, N_AUTO) !== AUTO) return mem.readI32(n, N_AUTO);
  return settle(n, w, AUTO);
}

// 0 = every flex container takes the general path, for the test that compares both.
let plainPaths = 1;
export function setPlainPaths(on: number): void { plainPaths = on; }

// How a table is laid out, in the apps that have one. SIZES: the widths of the contents, in LEAST and MOST; false for a box laid out as a block.
// AROUND: the px beside a text that is all there is in a box of a table. REACHES: as in `update.ts`, for a box of a table.
// CELLIN: the cell after LAST that starts in a column, 0 when there is none, and in X and Y where it is from the box of the column.
// DRESSED: the style of a box with what it has of the borders that the cells share, AGAIN when its table was not the last one asked. FORGET: gives back what a table has outside its record. FRAMES, PAINT:
// whether a table has such borders, and their quads. BELOW: the height of the captions after the rows of one that has them.
export interface TableLayout { least: number; most: number; sizes(n: number, s: number): boolean; beyond(n: number, tall: boolean): number; around(s: number): number; arrange(n: number, s: number, w: number, h: number): number; reaches(n: number): boolean; dressed(n: number, again: boolean): number; forget(n: number): void; frames(n: number): boolean; paint(n: number, x: number, y: number, space: number): void; below(grid: number): number; x: number; y: number; cellIn(col: number, last: number): number }
export let tables: TableLayout | undefined;
export function setTables(layout: TableLayout): void { tables = layout; }
// The box with a child on its top border, in the apps that have one (`legend.ts`). HIDE and WIDEN are around the widths of the contents, OPEN and
// SHUT around their arrangement, where OPEN says how much of the child goes past the border, -1 when the box has none. PAINT: whether it painted the box.
export interface Frames { hide(n: number): boolean; widen(n: number, insets: number): void; open(n: number, s: number, w: number): number; shut(n: number, s: number, w: number, h: number, tall: number, extra: number): number; paint(n: number, s: number, look: number, x: number, y: number, w: number, h: number, space: number): boolean }
export let frames: Frames | undefined;
export function setFrames(by: Frames): void { frames = by; }

// How many boxes had their inside arranged since the start, for the tests of cost.
export let boxesArranged = 0;
export function settle(n: number, w: number, h: number): number {
  const bits = mem.readI32(n, N_BITS), same = (bits & B_STALE) === 0 && mem.readI32(n, N_W) === w;
  if (same) {
    if (h === AUTO) { if ((bits & B_FORCED) === 0) return mem.readI32(n, N_H); }
    else if ((bits & B_FORCED) !== 0 && mem.readI32(n, N_H) === h) return h;
  } else mem.writeI32(n, N_AUTO, AUTO);
  const s = styleOf(n), flags = mem.readI32(s, S_FLAGS), natural = mem.readI32(n, N_AUTO);
  if (same && (bits & B_FREE) !== 0 && (h !== AUTO || natural !== AUTO)) {
    mem.writeI32(n, N_BITS, h === AUTO ? bits & ~(B_FORCED | B_LEARNED) : (bits & ~B_LEARNED) | B_FORCED);
    mem.writeI32(n, N_H, h === AUTO ? natural : h);
    return h === AUTO ? natural : h;
  }
  mem.writeI32(n, N_W, w);
  mem.writeI32(n, N_BITS, (bits & ~(B_STALE | B_FORCED | B_FREE | B_THROUGH | B_ESCAPES | B_PERCENT | B_LEARNED)) | (h === AUTO ? 0 : B_FORCED));
  boxesArranged += 1;
  let tall = AUTO, held = h;
  const extra = frames === undefined ? -1 : frames.open(n, s, w);
  if (extra >= 0 && h !== AUTO) held = overEnds(n, s, h - extra);
  if ((flags & (F_FLEX | F_GRID | F_TABLE)) === 0) tall = flow(n, s, flags, w, held);
  else if ((flags & F_TABLE) !== 0) tall = tables === undefined || (mem.readI32(s, S_PART) & PART_BITS) <= PART_CAPTION ? flow(n, s, flags, w, held) : tables.arrange(n, s, w, held);
  else if ((flags & F_GRID) !== 0) tall = grid(n, s, w, held);
  else {
    if ((flags & F_PLAIN_LINE) !== 0 && plainPaths !== 0) tall = plainFlex(n, s, flags, w, held);
    if (tall === AUTO) tall = flex(n, s, w, held);
  }
  if (extra >= 0 && frames !== undefined) tall = frames.shut(n, s, w, h, tall, extra);
  if (h === AUTO) {
    mem.writeI32(n, N_AUTO, tall);
    mem.writeI32(n, N_H, tall);
    return tall;
  }
  mem.writeI32(n, N_H, h);
  return h;
}

// A height of the border box, never less than padding and border: the content has no negative size.
export function overEnds(n: number, s: number, h: number): number {
  const container = mem.readI32(n, N_CONTAINER), width = container === AUTO ? 0 : container, ends = resolve(mem.readI32(s, S_IT), width) + resolve(mem.readI32(s, S_IB), width);
  return h < ends ? ends : h;
}

// Settles a box whose height comes from its own style. `base` is the content height of the parent, or AUTO.
export function settleStyled(n: number, s: number, w: number, base: number): number {
  const min = resolveTall(n, s, mem.readI32(s, S_MIN_H), base), max = resolveTall(n, s, mem.readI32(s, S_MAX_H), base);
  let h = resolveTall(n, s, mem.readI32(s, S_H), base);
  if (h <= FIT_CONTENT && mem.readF32(s, S_RATIO) > 0) {
    h = ratioHeight(n, s, w);
    if (min === AUTO && !clipsContents(s)) {
      const natural = naturalHeight(n, w);
      if (natural > h) h = natural;
    }
  }
  if (h > FIT_CONTENT) return settle(n, w, overEnds(n, s, clampSize(h, min, max)));
  if (min <= 0 && max < 0) return settle(n, w, AUTO);
  const natural = naturalHeight(n, w), fitted = overEnds(n, s, clampSize(natural, min, max));
  return settle(n, w, fitted === natural ? AUTO : fitted);
}
export function percentHeight(s: number): boolean {
  return ((mem.readI32(s, S_H) | mem.readI32(s, S_MIN_H) | mem.readI32(s, S_MAX_H)) & 1) !== 0;
}

// Position in the parent's border box, with the offsets of a relative box.
export function place(n: number, s: number, x: number, y: number, width: number, height: number): void {
  if ((mem.readI32(s, S_FLAGS) & F_RELATIVE) === 0) {
    mem.writeI32(n, N_X, x);
    mem.writeI32(n, N_Y, y);
    return;
  }
  const left = resolve(mem.readI32(s, S_LEFT), width), right = resolve(mem.readI32(s, S_RIGHT), width);
  const top = resolve(mem.readI32(s, S_TOP), height), bottom = resolve(mem.readI32(s, S_BOTTOM), height);
  mem.writeI32(n, N_X, x + (left !== AUTO ? left : right !== AUTO ? -right : 0));
  mem.writeI32(n, N_Y, y + (top !== AUTO ? top : bottom !== AUTO ? -bottom : 0));
}
// Where an absolute box would have been. It stays apart from X and Y, which hold where it is.
export function placeStatic(n: number, x: number, y: number): void {
  let entry = mem.readI32(n, N_EXTRA);
  if (entry === 0) { entry = newMargins(); mem.writeI32(n, N_EXTRA, entry); }
  mem.writeI32(marginTable, entry * MARGIN, x);
  mem.writeI32(marginTable, entry * MARGIN + 4, y);
}

function flow(n: number, s: number, flags: number, w: number, h: number): number {
  const container = mem.readI32(n, N_CONTAINER);
  const top = resolve(mem.readI32(s, S_IT), container), left = resolve(mem.readI32(s, S_IL), container);
  const bottom = resolve(mem.readI32(s, S_IB), container);
  let width = w - left - resolve(mem.readI32(s, S_IR), container);
  if (width < 0) width = 0;
  let first = AUTO, last = AUTO, y = top;
  if (mem.readI32(n, N_TEXT) !== 0) {
    y = top + textLines(n, s, width, left, top);
    if ((flags & F_MIDDLE) === 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_FREE);
    if (h !== AUTO && (flags & F_MIDDLE) !== 0) y = top + textLines(n, s, width, left, top + middleOf(h - bottom - y));
    return y + bottom;
  }
  const height = h === AUTO ? AUTO : h - top - bottom, end = n + mem.readI32(n, N_SPAN) * NODE, root = (flags & F_ROOT) !== 0;
  // A component of the system has a natural height, as an <iframe>: what stretches it or gives it one wins.
  if (h === AUTO && end === n + NODE && mem.readI32(s, S_PICTURE) === HOLE) {
    mem.writeI32(n, N_BASE, AUTO);
    mem.writeI32(n, N_LAST, AUTO);
    return top + HOLE_TALL + bottom;
  }
  // Margins still to be applied, and whether nothing has separated them from the top edge yet.
  let above = 0, below = 0, open = !root && top === 0, blank = true, leadAbove = 0, leadBelow = 0, percent = 0;
  let c = n + NODE;
  while (c < end) {
    const cs = styleOf(c), cf = mem.readI32(cs, S_FLAGS);
    if ((cf & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) {
      if ((cf & F_NONE) === 0) placeStatic(c, left, open ? y : y + above + below);
      c += mem.readI32(c, N_SPAN) * NODE;
      continue;
    }
    if ((cf & F_INLINE) !== 0) {
      if (runEmpty(c, end)) { c = emptyRun(c, end, left, open ? y : y + above + below); continue; }
      if (open) { leadAbove = above; leadBelow = below; open = false; } else y += above + below;
      above = 0;
      below = 0;
      blank = false;
      y += layoutRun(n, s, c, end, width, height, left, y);
      if (first === AUTO) first = runBaseFirst;
      if (runBaseLast !== AUTO) last = runBaseLast;
      c = runEnd(c, end);
      continue;
    }
    prepare(c, cs, width);
    let ml = resolve(mem.readI32(cs, S_ML), width), mr = resolve(mem.readI32(cs, S_MR), width);
    let mt = resolve(mem.readI32(cs, S_MT), width), mb = resolve(mem.readI32(cs, S_MB), width);
    if (mt === AUTO) mt = 0;
    if (mb === AUTO) mb = 0;
    const cw = widthIn(c, cs, width, width - edgeOf(ml) - edgeOf(mr), height, true);
    if (ml === AUTO || mr === AUTO) {
      const free = width - cw - (ml === AUTO ? 0 : ml) - (mr === AUTO ? 0 : mr);
      if (ml !== AUTO) mr = free;
      else if (mr !== AUTO) ml = free > 0 ? free : 0;
      else ml = free > 0 ? free >> 1 : 0;
    }
    if (percentHeight(cs)) percent = B_PERCENT;
    const tall = settleStyled(c, cs, cw, height), cb = mem.readI32(c, N_BITS);
    // The top margin of the box and those that leave through its top.
    if (mt > above) above = mt;
    if (mt < below) below = mt;
    const entry = (cb & B_ESCAPES) !== 0 ? marginTable + mem.readI32(c, N_EXTRA) * MARGIN : 0;
    if (entry !== 0) {
      if (mem.readI32(entry, 0) > above) above = mem.readI32(entry, 0);
      if (mem.readI32(entry, 4) < below) below = mem.readI32(entry, 4);
    }
    if ((cb & B_THROUGH) !== 0) {
      place(c, cs, left + ml, open ? y : y + above + below, width, height);
      if (mb > above) above = mb;
      if (mb < below) below = mb;
    } else {
      if (open) { leadAbove = above; leadBelow = below; open = false; } else y += above + below;
      place(c, cs, left + ml, y, width, height);
      if (mem.readI32(c, N_BASE) !== AUTO) {
        if (first === AUTO) first = y + mem.readI32(c, N_BASE);
        last = y + mem.readI32(c, N_LAST);
      }
      y += tall;
      above = mb > 0 ? mb : 0;
      below = mb < 0 ? mb : 0;
      if (entry !== 0) {
        if (mem.readI32(entry, 8) > above) above = mem.readI32(entry, 8);
        if (mem.readI32(entry, 12) < below) below = mem.readI32(entry, 12);
      }
      blank = false;
    }
    c += mem.readI32(c, N_SPAN) * NODE;
  }
  let bits = percent, tailAbove = 0, tailBelow = 0;
  if (open) {
    // Nothing separated the margins from the top edge: they leave through it.
    leadAbove = above;
    leadBelow = below;
    if (blank && bottom === 0 && (h === AUTO || h === 0)) bits |= B_THROUGH;
  } else if (h === AUTO) {
    if (bottom === 0 && !root) { tailAbove = above; tailBelow = below; } else y += above + below;
  }
  if ((leadAbove | leadBelow | tailAbove | tailBelow) !== 0) {
    let entry = mem.readI32(n, N_EXTRA);
    if (entry === 0) { entry = newMargins(); mem.writeI32(n, N_EXTRA, entry); }
    entry = marginTable + entry * MARGIN;
    mem.writeI32(entry, 0, leadAbove);
    mem.writeI32(entry, 4, leadBelow);
    mem.writeI32(entry, 8, tailAbove);
    mem.writeI32(entry, 12, tailBelow);
    bits |= B_ESCAPES;
  }
  if (bits !== 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | bits);
  if (h !== AUTO && (flags & F_MIDDLE) !== 0) {
    const shift = middleOf(h - bottom - y);
    if (shift !== 0) {
      shiftChildren(n, end, shift);
      if (first !== AUTO) { first += shift; last += shift; }
    }
  }
  mem.writeI32(n, N_BASE, first);
  mem.writeI32(n, N_LAST, last);
  if (h === AUTO && (flags & F_KEEPS) !== 0) { const own = mem.readI32(rareOf(s), RARE_TALL); if (own > 0) return top + own + bottom; }
  return (y > top ? y : top) + bottom;
}

function middleOf(free: number): number { return free > 0 ? free >> 1 : 0; }
export function shiftChildren(n: number, end: number, shift: number): void {
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    mem.writeI32(c, N_Y, mem.readI32(c, N_Y) + shift);
    shiftFragments(c, shift);
  }
}
// The fragments of an inline box and of all that is in it are relative to the block, not to their parent.
export function shiftFragments(n: number, shift: number): void {
  if ((mem.readI32(styleOf(n), S_FLAGS) & (F_INLINE | F_ATOMIC | F_NONE | F_ABSOLUTE | F_FIXED)) !== F_INLINE) return;
  for (let g = mem.readI32(n, N_EXTRA); g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT + G_NEXT)) {
    const at = fragmentTable + g * FRAGMENT;
    mem.writeI32(at, G_Y, mem.readI32(at, G_Y) + shift);
    mem.writeI32(at, G_BASE, mem.readI32(at, G_BASE) + shift);
  }
  for (let c = n + NODE, end = n + mem.readI32(n, N_SPAN) * NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) shiftFragments(c, shift);
}

// The width of a box: what its style says, or else all that is AVAILABLE when it FILLS it, or as its contents. What goes by the contents, and what
// says nothing, goes by the height before, through a ratio. WIDTH and HEIGHT: of the percentages.
export function widthIn(c: number, cs: number, width: number, available: number, height: number, fills: boolean): number {
  const word = mem.readI32(cs, S_W);
  let w = usedWidth(c, word, width, available);
  const open = w === AUTO || word <= FIT_CONTENT * 2;
  if (w === AUTO && fills) w = available;
  if (open && mem.readF32(cs, S_RATIO) > 0) w = widthByRatio(c, cs, w, available, height);
  else if (w === AUTO) w = shrinkWidth(c, available);
  return edgedWidth(c, cs, w, width, available);
}
// The width after min-width and max-width, never less than padding and border.
export function edgedWidth(c: number, cs: number, w: number, width: number, available: number): number {
  const edges = resolve(mem.readI32(cs, S_IL), width) + resolve(mem.readI32(cs, S_IR), width);
  const v = clampSize(w, usedWidth(c, mem.readI32(cs, S_MIN_W), width, available), usedWidth(c, mem.readI32(cs, S_MAX_W), width, available));
  return v < edges ? edges : v;
}
// Shrink-to-fit boxes in a line.
export function settleFloat(n: number, s: number, width: number, height: number, margins: number): void {
  prepare(n, s, width);
  settleStyled(n, s, widthIn(n, s, width, width - margins, height, false), height);
}
export function edgeOf(v: number): number { return v === AUTO ? 0 : v; }

// Inline layout: a run of inline-level siblings becomes a flat list of items (text, the two sides of a box, atomic boxes,
const ITEM = 48;
const I_KIND = 0, I_NODE = 4, I_STYLE = 8, I_BOX = 12, I_WIDTH = 16, I_UP = 20, I_DOWN = 24, I_RAISE = 28, I_GROUP = 32, I_ABOVE = 36, I_BELOW = 40, I_X = 44;
const K_TEXT = 0, K_OPEN = 1, K_CLOSE = 2, K_ATOMIC = 3, K_BREAK = 4, K_OUT = 5, K_MAY_BREAK = 6;
// ENTRY: item, first piece, end piece, font units, letters, width, whether it starts with the space before the text.
const ENTRY = 28;
const E_ITEM = 0, E_FIRST = 4, E_END = 8, E_UNITS = 12, E_LETTERS = 16, E_WIDTH = 20, E_LEAD = 24;

export let runBaseFirst = AUTO, runBaseLast = AUTO, widestLine = 0;

// LAST: the line is the last of its block, or a break ends it. Justified lines start where the others do.
export function alignShift(s: number, free: number, last: boolean): number {
  if (free <= 0) return 0;
  const align = alignOfLine(s, last);
  return align === 1 ? free >> 1 : align === 2 ? free : 0;
}
function alignOfLine(s: number, last: boolean): number { const both = field(s, A_TEXT); return last ? both >> 2 : both & 3; }
// The spaces of a line of a justified block are widened until the line is as wide as the block. Those that `pre` keeps are letters of the text.
function stretches(s: number, last: boolean): boolean { return alignOfLine(s, last) === 3 && keptSpaces(s) === false; }
function keptSpaces(s: number): boolean { const white = field(s, A_WHITE) & WHITE_KIND; return white === WHITE_PRE || white === WHITE_PRE_WRAP; }
// The spaces after the pieces from `first` to before `end`.
function spacesBetween(record: number, first: number, end: number): number {
  const at = pieceTable + mem.readI32(record, T_FIRST) * PIECE;
  let found = 0;
  for (let p = first; p < end; p++) if (spaceOf(at + p * PIECE) > 0) found += 1;
  return found;
}
// The spaces of an entry of a line that are between two things of it. AFTER: something of the line follows it.
function gapsOf(items: number, e: number, after: boolean): number {
  const at = items + mem.readI32(e, E_ITEM);
  if (mem.readI32(at, I_KIND) !== K_TEXT || keptSpaces(styleTable + mem.readI32(at, I_STYLE))) return 0;
  const first = mem.readI32(e, E_FIRST), end = mem.readI32(e, E_END);
  const lead = mem.readI32(e, E_LEAD) !== 0 && (end > first || after) ? 1 : 0;
  return lead + spacesBetween(textTable + mem.readI32(nodeTable + mem.readI32(at, I_NODE), N_TEXT) * TEXT, first, after ? end : end - 1);
}
// The last entry of a line that takes room: a text with letters or an atomic box.
function lastSolid(items: number, entries: number, count: number): number {
  for (let k = count - 1; k >= 0; k--) {
    const e = entries + k * ENTRY, kind = mem.readI32(items + mem.readI32(e, E_ITEM), I_KIND);
    if (kind === K_ATOMIC || (kind === K_TEXT && mem.readI32(e, E_END) > mem.readI32(e, E_FIRST))) return k;
  }
  return -1;
}

// A line of the browser holds 1/64 px more than there is.
const EPSILON = 1;
// Of the block whose lines are being made: how many there may be, 0 = any, whether one that is too wide is cut, and the width of the ellipsis.
let cutsAfter = 0, cutsWide = false, cutsDots = 0;
function readCuts(s: number): boolean {
  if ((mem.readI32(s, S_FLAGS) & F_CUTS) === 0) return false;
  const clamp = mem.readI32(rareOf(s), RARE_CLAMP);
  cutsAfter = clamp & CLAMP_LINES;
  cutsWide = (clamp & CLAMP_WIDE) !== 0;
  cutsDots = dotsLength(s);
  return true;
}
// Whether a line ends in an ellipsis. MORE: there are others after it.
function endsInDots(line: number, more: boolean, wide: number, room: number): boolean { return (more && line === cutsAfter - 1) || (cutsWide && wide > room + EPSILON); }
// The spaces that `pre-wrap` keeps at the end of a paragraph count while there is room for them.
function withSpaces(used: number, units: number, letters: number, room: number, s: number): number {
  return Math.max(used, Math.min(room, textLength(units, letters, s)));
}
// The next line of `textLines`: where it starts, and what it takes above its baseline and in all. LENT: the text whose lines may be taller, by
// the letters another face lends it.
let rowTop = 0, rowUp = 0, rowTall = 0, rowFirst = 0, rowBase = 0, rowLent = 0, rows = 0, rowsMost = 0, rowsEnd = 0;
// FREE: what the line leaves of the block, for a justified one to share among its spaces.
function newRow(n: number, s: number, x: number, wide: number, free: number, first: number, end: number, last: boolean): void {
  let up = rowUp, tall = rowTall;
  if (rowLent !== 0 && lentBetween(rowLent, s, first, end)) { lentLine(s); up = lentUp; tall = lentTall; }
  const gaps = free > 0 && stretches(s, last) ? spacesBetween(textTable + mem.readI32(n, N_TEXT) * TEXT, first, end - 1) : 0, extra = gaps > 0 ? Math.floor(free / gaps) : 0;
  newFragment(n, x + alignShift(s, free, last), rowTop, wide + extra * gaps, tall, rowTop + up, first, end);
  if (extra > 0) stretchFragment(extra);
  if (rows === 0) rowFirst = rowTop + up;
  rowTop += tall;
  rows += 1;
  // The lines after the last one that is seen take no room.
  if (rowsMost === 0 || rows <= rowsMost) { rowBase = rowTop - tall + up; rowsEnd = rowTop; }
}
// The lines of a block whose only content is its own text. Returns their height.
export function textLines(n: number, s: number, width: number, left: number, top: number): number {
  const record = textTable + mem.readI32(n, N_TEXT) * TEXT, pieces = mem.readI32(record, T_PIECES);
  freeFragments(n);
  if (pieces === 0) { mem.writeI32(n, N_BASE, AUTO); mem.writeI32(n, N_LAST, AUTO); return 0; }
  const flags = mem.readI32(s, S_FLAGS), nowrap = (flags & F_NOWRAP) !== 0, bits = mem.readI32(record, T_BITS);
  let tall = mem.readI32(s, S_LINE), base = top + mem.readI32(s, S_UP);
  const total = textLength(mem.readI32(record, T_WIDTH), mem.readI32(record, T_LETTERS), s), indent = mem.readI32(s, S_INDENT);
  const cuts = readCuts(s), single = (nowrap || total + indent <= width + EPSILON) && (bits & TEXT_BREAKS) === 0 && !stretches(s, true);
  const lent = (bits & TEXT_LENT) !== 0 && (flags & F_LINE_NORMAL) !== 0;
  if (single) {
    if (lent) { lentLine(s); tall = lentTall; base = top + lentUp; }
    mem.writeI32(n, N_BASE, base);
    mem.writeI32(n, N_LAST, base);
    // A single line has a fragment only when it is cut.
    if (cuts && endsInDots(0, false, total, width - indent)) { newFragment(n, left + indent, top, total, tall, base, 0, pieces); cutFragment(Math.max(1, width - indent - cutsDots)); }
    return tall;
  }
  const at = pieceTable + mem.readI32(record, T_FIRST) * PIECE;
  const keeps = (field(s, A_WHITE) & WHITE_KIND) === WHITE_PRE_WRAP;
  rowTop = top; rowUp = base - top; rowTall = tall; rowLent = lent ? mem.readI32(n, N_TEXT) : 0; rows = 0; rowsMost = cuts ? cutsAfter : 0;
  // OPEN: the last piece that may start a line, and how much was used before it. A word is only cut in a line that has nothing else.
  let first = 0, units = 0, letters = 0, gap = 0, spaces = 0, used = 0, start = indent, open = 0, openUsed = 0;
  for (let p = 0; p < pieces; p++) {
    const piece = at + p * PIECE, own = lettersOf(piece);
    const next = textLength(units + gap + mem.readI32(piece, P_WIDTH), letters + spaces + own, s);
    if (p > first && mem.readI32(piece, P_SPACE - PIECE) !== GLUED) { open = p; openUsed = used; }
    if (p > first && !nowrap && next + start > width + EPSILON) {
      if (open > first && open < p) {
        newRow(n, s, left + start, openUsed, width - openUsed - start, first, open, false);
        if (cuts && endsInDots(rows - 1, true, openUsed, width - start)) cutFragment(Math.max(1, width - start - cutsDots));
        first = open;
        p = open - 1;
        start = 0; units = 0; letters = 0; gap = 0; spaces = 0; used = 0;
        continue;
      }
      newRow(n, s, left + start, used, width - used - start, first, p, false);
      if (cuts && endsInDots(rows - 1, true, used, width - start)) cutFragment(Math.max(1, width - start - cutsDots));
      first = p;
      start = 0;
      units = mem.readI32(piece, P_WIDTH);
      letters = own;
      used = textLength(units, letters, s);
    } else {
      units += gap + mem.readI32(piece, P_WIDTH);
      letters += spaces + own;
      used = next;
    }
    gap = spaceOf(piece);
    spaces = spacesOf(piece);
    if (mem.readI32(piece, P_LETTERS) < 0) {
      if (keeps && gap > 0) used = withSpaces(used, units + gap, letters + spaces, width - start, s);
      newRow(n, s, left + start, used, width - used - start, first, p + 1, true);
      if (cuts && endsInDots(rows - 1, p + 1 < pieces, used, width - start)) cutFragment(Math.max(1, width - start - cutsDots));
      first = p + 1;
      start = 0; units = 0; letters = 0; gap = 0; spaces = 0; used = 0;
    }
  }
  if (first < pieces) {
    if (keeps && gap > 0) used = withSpaces(used, units + gap, letters + spaces, width - start, s);
    newRow(n, s, left + start, used, width - used - start, first, pieces, true);
    if (cuts && endsInDots(rows - 1, false, used, width - start)) cutFragment(Math.max(1, width - start - cutsDots));
  }
  mem.writeI32(n, N_BASE, rowFirst);
  mem.writeI32(n, N_LAST, rowBase);
  return rowsEnd - top;
}

function inRun(n: number): boolean {
  const f = mem.readI32(styleOf(n), S_FLAGS);
  return (f & (F_INLINE | F_NONE | F_ABSOLUTE | F_FIXED)) !== 0;
}
// The first sibling after the run that starts at `c`.
export function runEnd(c: number, end: number): number {
  let n = c;
  while (n < end && inRun(n)) n += mem.readI32(n, N_SPAN) * NODE;
  return n;
}
// A run without a line still says where its absolute boxes would be. Returns its end.
function emptyRun(from: number, end: number, x: number, y: number): number {
  const until = runEnd(from, end);
  for (let n = from; n < until; n += NODE) {
    const f = mem.readI32(styleOf(n), S_FLAGS);
    if ((f & (F_NONE | F_ABSOLUTE | F_FIXED)) === 0) continue;
    if ((f & F_NONE) === 0) placeStatic(n, x, y);
    n += (mem.readI32(n, N_SPAN) - 1) * NODE;
  }
  return until;
}
// Whether the run makes no line at all: only collapsed spaces and boxes without edges.
export function runEmpty(c: number, end: number): boolean {
  let n = c;
  while (n < end) {
    const s = styleOf(n), f = mem.readI32(s, S_FLAGS);
    if ((f & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) { n += mem.readI32(n, N_SPAN) * NODE; continue; }
    if ((f & F_INLINE) === 0) return true;
    if ((f & F_ATOMIC) !== 0 || ((mem.readI32(n, N_BITS) & B_BREAK) !== 0 && mem.readI32(n, N_TEXT) === 0)) return false;
    const text = mem.readI32(n, N_TEXT);
    if (text !== 0 && mem.readI32(textTable, text * TEXT + T_PIECES) !== 0) return false;
    if ((mem.readI32(s, S_IL) | mem.readI32(s, S_IR) | mem.readI32(s, S_ML) | mem.readI32(s, S_MR)) !== 0) return false;
    n += NODE;
  }
  return true;
}

function newItem(kind: number, n: number, s: number, box: number, width: number): number {
  const at = scratchTake(ITEM);
  mem.writeI32(at, I_KIND, kind);
  mem.writeI32(at, I_NODE, n - nodeTable);
  mem.writeI32(at, I_STYLE, s - styleTable);
  mem.writeI32(at, I_BOX, box);
  mem.writeI32(at, I_WIDTH, width);
  mem.writeI32(at, I_GROUP, 0);
  return at;
}

// Raises an item against the box around it (`parent`, or the block `block` when it is -1).
function raise(items: number, at: number, s: number, parent: number, block: number, up: number, down: number): void {
  const ps = parent < 0 ? block : styleTable + mem.readI32(items, parent + I_STYLE), how = field(s, A_RAISE);
  mem.writeI32(at, I_UP, up);
  mem.writeI32(at, I_DOWN, down);
  if (how === R_TOP || how === R_BOTTOM) {
    mem.writeI32(at, I_RAISE, 0);
    mem.writeI32(at, I_GROUP, at - items + 1);
    return;
  }
  let v = parent < 0 ? 0 : mem.readI32(items, parent + I_RAISE);
  if (how === R_TEXT_TOP) v += mem.readI32(ps, S_ASCENT) - up;
  else if (how === R_TEXT_BOTTOM) v += down - mem.readI32(ps, S_DESCENT);
  else if (how === R_MIDDLE) v += mem.readI32(ps, S_X_HALF) - ((up - down) >> 1);
  else if (how !== R_BASELINE) v += mem.readI32(s, S_RAISE);
  mem.writeI32(at, I_RAISE, v);
  if (parent >= 0) mem.writeI32(at, I_GROUP, mem.readI32(items, parent + I_GROUP));
}

// Items of the siblings from `c` to the end of the run. `mode`: 0 lays atomic boxes out in `width`; 1 and 2 only ask for
// their min-content or max-content width. Returns the end of the run.
function collect(items: number, block: number, c: number, end: number, box: number, width: number, height: number, mode: number, nested: boolean): number {
  let n = c;
  while (n < end) {
    const s = styleOf(n), f = mem.readI32(s, S_FLAGS), next = n + mem.readI32(n, N_SPAN) * NODE;
    if ((f & F_NONE) !== 0) { n = next; continue; }
    if ((f & (F_ABSOLUTE | F_FIXED)) !== 0) { if (mode === 0) newItem(K_OUT, n, s, box, 0); n = next; continue; }
    if ((f & F_INLINE) === 0 && !nested) return n;
    if ((mem.readI32(n, N_BITS) & B_BREAK) !== 0) { newItem(mem.readI32(n, N_TEXT) === 0 ? K_BREAK : K_MAY_BREAK, n, s, box, 0); n = next; continue; }
    const base = mode === 0 ? width : 0;
    let ml = resolve(mem.readI32(s, S_ML), base), mr = resolve(mem.readI32(s, S_MR), base);
    if (ml === AUTO) ml = 0;
    if (mr === AUTO) mr = 0;
    if ((f & F_ATOMIC) !== 0 || (f & F_INLINE) === 0) {
      const at = newItem(K_ATOMIC, n, s, box, 0);
      if (mode !== 0) mem.writeI32(at, I_WIDTH, contribution(n, s, mode === 1) + ml + mr);
      else {
        settleFloat(n, s, width, percentHeight(s) ? heightFor(n, height) : height, ml + mr);
        mem.writeI32(at, I_WIDTH, mem.readI32(n, N_W) + ml + mr);
        const mt = edgeOf(resolve(mem.readI32(s, S_MT), width)), mb = edgeOf(resolve(mem.readI32(s, S_MB), width)), tall = mem.readI32(n, N_H);
        let baseline = (f & (F_FLEX | F_GRID)) !== 0 ? mem.readI32(n, N_BASE) : mem.readI32(n, N_LAST);
        if ((f & F_BOTTOM_BASELINE) !== 0) baseline = tall;
        else if (baseline === AUTO || (clipsContents(s) && (f & (F_FLEX | F_GRID)) === 0)) baseline = tall + mb;
        raise(items, at, s, box, block, baseline + mt, tall - baseline + mb);
      }
      n = next;
      continue;
    }
    const text = mem.readI32(n, N_TEXT), sides = mem.readI32(n, N_SPAN) !== 1 || text === 0 || hasElement(n, s);
    if (mode === 0) freeFragments(n);
    if (!sides) { newItem(K_TEXT, n, s, box, 0); n = next; continue; }
    const left = resolve(mem.readI32(s, S_IL), base), right = resolve(mem.readI32(s, S_IR), base);
    const open = newItem(K_OPEN, n, s, box, ml + left), at = open - items;
    raise(items, open, s, box, block, mem.readI32(s, S_UP), mem.readI32(s, S_DOWN));
    if (text !== 0) newItem(K_TEXT, n, s, at, 0);
    collect(items, block, n + NODE, next, at, width, height, mode, true);
    newItem(K_CLOSE, n, s, at, right + mr);
    n = next;
  }
  return n;
}
// What the percentages of the height of a box in a line are of: the height of the block around the line, that is arranged again when it changes.
function heightFor(n: number, height: number): number {
  let block = n;
  do block -= mem.readI32(block, N_UP) * NODE; while ((mem.readI32(styleOf(block), S_FLAGS) & (F_INLINE | F_ATOMIC)) === F_INLINE);
  mem.writeI32(block, N_BITS, mem.readI32(block, N_BITS) | B_PERCENT);
  return height === AUTO || onlyLimited(block, height) ? AUTO : height;
}
// A text node of its own has the style of an inline box without edges; it needs no box when it raises nothing.
function hasElement(n: number, s: number): boolean { return (mem.readI32(n, N_BITS) & B_ELEMENT) !== 0 || field(s, A_RAISE) !== R_BASELINE; }

// The cut: where the line would end and what the last text had by then.
let cutItem = 0, cutPiece = 0, cutUsed = 0, cutEntry = -1, cutEnd = 0, cutUnits = 0, cutLetters = 0, cutWidth = 0, cutTotal = 0, cutSet = 0;
// Whether the lines are only to know a size: then `overflow-wrap: break-word` does not cut.
let measuring = false;
let lineItem = 0, linePiece = 0, lineCount = 0, lineWidth = 0, lineSolid = 0;
// Whether the line that was made ends at a break of the text, and not where the room did.
let lineForced = false;

// How good a cut is: where a line may end, or where a word is cut because nothing else helps.
const CUT_FREE = 1, CUT_FORCED = 2;
function setCut(entries: number, item: number, piece: number, count: number, entry: number, total: number): void {
  cutSet = CUT_FREE;
  cutItem = item; cutPiece = piece; cutUsed = count; cutEntry = entry; cutTotal = total;
  if (entry < 0) return;
  const e = entries + entry * ENTRY;
  cutEnd = mem.readI32(e, E_END); cutUnits = mem.readI32(e, E_UNITS); cutLetters = mem.readI32(e, E_LETTERS); cutWidth = mem.readI32(e, E_WIDTH);
}
function newEntry(entries: number, count: number, item: number, first: number, width: number): void {
  const e = entries + count * ENTRY;
  mem.writeI32(e, E_ITEM, item);
  mem.writeI32(e, E_FIRST, first);
  mem.writeI32(e, E_END, first);
  mem.writeI32(e, E_UNITS, 0);
  mem.writeI32(e, E_LETTERS, 0);
  mem.writeI32(e, E_WIDTH, width);
  mem.writeI32(e, E_LEAD, 0);
}

// One line from the cursor (lineItem, linePiece). Leaves the cursor after it and the entries of the line in `entries`.
function nextLine(items: number, itemsEnd: number, entries: number, block: number, available: number): void {
  let item = lineItem, piece = linePiece, count = 0, total = 0, space = 0, spaces = 0, spaceEntry = -1, after = true, text = -1;
  const wraps = (mem.readI32(block, S_FLAGS) & F_NOWRAP) === 0;
  lineSolid = 0;
  lineForced = false;
  cutSet = 0;
  while (item < itemsEnd) {
    const at = items + item, kind = mem.readI32(at, I_KIND);
    if (kind === K_TEXT) {
      const s = styleTable + mem.readI32(at, I_STYLE), record = textTable + mem.readI32(nodeTable + mem.readI32(at, I_NODE), N_TEXT) * TEXT;
      const pieces = mem.readI32(record, T_PIECES), first = pieceTable + mem.readI32(record, T_FIRST) * PIECE, wrap = (mem.readI32(s, S_FLAGS) & F_NOWRAP) === 0;
      const cuts = field(s, A_WHITE) & CUT_ANY, parts = wrap && (cuts === CUT_ANY || (cuts === CUT_WORD && !measuring));
      text = -1;
      if (piece === 0 && !after && (mem.readI32(record, T_BITS) & TEXT_LEADS) !== 0) {
        text = count;
        newEntry(entries, count, item, 0, 0);
        mem.writeI32(entries, count * ENTRY + E_LEAD, 1);
        count += 1;
        space = mem.readI32(record, T_LEAD);
        spaces = 1;
        spaceEntry = text;
        after = true;
        if (wrap) setCut(entries, pieces === 0 ? item + ITEM : item, 0, count, text, total);
      }
      while (piece < pieces) {
        const p = first + piece * PIECE, own = lettersOf(p);
        let next = total, units = mem.readI32(p, P_WIDTH), more = own, was = 0;
        if (text >= 0) { const e = entries + text * ENTRY; units += mem.readI32(e, E_UNITS); more += mem.readI32(e, E_LETTERS); was = mem.readI32(e, E_WIDTH); }
        if (spaceEntry >= 0) {
          if (spaceEntry === text) { units += space; more += spaces; } else next += spaceGrowth(items, entries + spaceEntry * ENTRY, space, spaces);
        }
        const wide = textLength(units, more, s);
        next += wide - was;
        if (next > available + EPSILON) {
          if (cutSet === 0 && parts && lineSolid !== 0 && spaceEntry < 0) setCut(entries, item, piece, count, text, total);
          if (cutSet !== 0) { cutLine(entries); return; }
        }
        if (text < 0) { text = count; newEntry(entries, count, item, piece, 0); count += 1; }
        if (spaceEntry >= 0 && spaceEntry !== text) keepSpace(items, entries + spaceEntry * ENTRY, space, spaces);
        spaceEntry = -1;
        const e = entries + text * ENTRY;
        mem.writeI32(e, E_END, piece + 1);
        mem.writeI32(e, E_UNITS, units);
        mem.writeI32(e, E_LETTERS, more);
        mem.writeI32(e, E_WIDTH, wide);
        total = next;
        lineSolid = 1;
        after = false;
        piece += 1;
        if (cutSet === CUT_FORCED) cutSet = 0;
        if (mem.readI32(p, P_LETTERS) < 0) {
          lineForced = true;
          lineItem = piece < pieces ? item : item + ITEM; linePiece = piece < pieces ? piece : 0; lineCount = count; lineWidth = total;
          return;
        }
        space = spaceOf(p);
        spaces = spacesOf(p);
        if (space > 0) { spaceEntry = text; after = true; }
        if (wrap && (space > 0 || (piece < pieces && mem.readI32(p, P_SPACE) !== GLUED))) setCut(entries, piece < pieces ? item : item + ITEM, piece < pieces ? piece : 0, count, text, total);
        // A word that has to be cut before the first letter of the next element is cut outside of it.
        else if (parts && piece === pieces && cutSet !== CUT_FREE) { setCut(entries, item + ITEM, 0, count, text, total); cutSet = CUT_FORCED; }
      }
      piece = 0;
      item += ITEM;
      continue;
    }
    // A <wbr>: the line may end here, even with `nowrap` or `pre`, as in Chrome. It takes no room.
    if (kind === K_MAY_BREAK) {
      if (lineSolid !== 0) setCut(entries, item + ITEM, 0, count, text, total);
      item += ITEM;
      continue;
    }
    const width = mem.readI32(at, I_WIDTH);
    if (kind === K_ATOMIC) {
      if (wraps && lineSolid !== 0) setCut(entries, item, 0, count, text, total);
      let next = total + width;
      if (spaceEntry >= 0) next += spaceGrowth(items, entries + spaceEntry * ENTRY, space, spaces);
      if (next > available + EPSILON && cutSet !== 0) { cutLine(entries); return; }
      if (spaceEntry >= 0) keepSpace(items, entries + spaceEntry * ENTRY, space, spaces);
      spaceEntry = -1;
      total = next;
      newEntry(entries, count, item, 0, width);
      count += 1;
      lineSolid = 1;
      after = false;
      if (wraps) setCut(entries, item + ITEM, 0, count, text, total);
    } else {
      const follows = cutSet !== 0 && cutItem === item && cutPiece === 0;
      newEntry(entries, count, item, 0, width);
      count += 1;
      total += width;
      if (width !== 0) lineSolid = 1;
      if (kind === K_CLOSE && follows) { const free = cutSet; setCut(entries, item + ITEM, 0, count, cutEntry, total); cutSet = free; }
      if (kind === K_BREAK) {
        lineSolid = 1;
        lineForced = true;
        lineItem = item + ITEM; linePiece = 0; lineCount = count; lineWidth = total;
        return;
      }
    }
    item += ITEM;
  }
  lineItem = item; linePiece = 0; lineCount = count; lineWidth = total;
}
function spaceGrowth(items: number, e: number, space: number, spaces: number): number {
  const s = styleTable + mem.readI32(items + mem.readI32(e, E_ITEM), I_STYLE);
  return textLength(mem.readI32(e, E_UNITS) + space, mem.readI32(e, E_LETTERS) + spaces, s) - mem.readI32(e, E_WIDTH);
}
function keepSpace(items: number, e: number, space: number, spaces: number): void {
  const grown = spaceGrowth(items, e, space, spaces);
  mem.writeI32(e, E_UNITS, mem.readI32(e, E_UNITS) + space);
  mem.writeI32(e, E_LETTERS, mem.readI32(e, E_LETTERS) + spaces);
  mem.writeI32(e, E_WIDTH, mem.readI32(e, E_WIDTH) + grown);
}
function cutLine(entries: number): void {
  if (cutEntry >= 0) {
    const e = entries + cutEntry * ENTRY;
    mem.writeI32(e, E_END, cutEnd); mem.writeI32(e, E_UNITS, cutUnits); mem.writeI32(e, E_LETTERS, cutLetters); mem.writeI32(e, E_WIDTH, cutWidth);
  }
  lineItem = cutItem; linePiece = cutPiece; lineCount = cutUsed; lineWidth = cutTotal;
}
// A line has at most an entry for each item left, plus one.
function entryRoom(items: number, itemsEnd: number): number { return scratchTake((((itemsEnd / ITEM) | 0) + 2) * ENTRY); }

// The widest line of the run with every opportunity taken (`least`) or none. Returns the end of the run.
export function inlineSizes(n: number, s: number, c: number, end: number, least: boolean): number {
  const mark = scratchMark(), items = scratch + mark, stop = collect(items, s, c, end, -1, 0, AUTO, least ? 1 : 2, false);
  const itemsEnd = scratchMark() - mark, entries = entryRoom(items, itemsEnd);
  let widest = 0;
  lineItem = 0;
  linePiece = 0;
  measuring = true;
  while (lineItem < itemsEnd) {
    nextLine(items, itemsEnd, entries, s, least ? 0 : -AUTO);
    if (lineWidth > widest) widest = lineWidth;
  }
  measuring = false;
  scratchReset(mark);
  widestLine = widest;
  return stop;
}

let boxUp = 0, boxDown = 0;
function stretchLine(items: number, at: number): void {
  const up = mem.readI32(at, I_RAISE) + mem.readI32(at, I_UP), down = mem.readI32(at, I_DOWN) - mem.readI32(at, I_RAISE), group = mem.readI32(at, I_GROUP);
  if (group === 0) {
    if (up > boxUp) boxUp = up;
    if (down > boxDown) boxDown = down;
    return;
  }
  const g = items + group - 1;
  if (g === at) { mem.writeI32(g, I_ABOVE, up); mem.writeI32(g, I_BELOW, down); return; }
  if (up > mem.readI32(g, I_ABOVE)) mem.writeI32(g, I_ABOVE, up);
  if (down > mem.readI32(g, I_BELOW)) mem.writeI32(g, I_BELOW, down);
}
// The same for a text with letters that another face lends it, against the box around it.
function stretchLent(items: number, box: number, s: number): void {
  lentLine(s);
  const lift = box < 0 ? 0 : mem.readI32(items, box + I_RAISE), group = box < 0 ? 0 : mem.readI32(items, box + I_GROUP), up = lift + lentUp, down = lentTall - lentUp - lift;
  if (group === 0) { boxUp = Math.max(boxUp, up); boxDown = Math.max(boxDown, down); return; }
  const g = items + group - 1;
  mem.writeI32(g, I_ABOVE, Math.max(mem.readI32(g, I_ABOVE), up));
  mem.writeI32(g, I_BELOW, Math.max(mem.readI32(g, I_BELOW), down));
}
function stretchGroup(items: number, at: number): void {
  if (mem.readI32(at, I_GROUP) !== at - items + 1) return;
  const tall = mem.readI32(at, I_ABOVE) + mem.readI32(at, I_BELOW);
  if (tall <= boxUp + boxDown) return;
  if (field(styleTable + mem.readI32(at, I_STYLE), A_RAISE) === R_TOP) boxDown = tall - boxUp; else boxUp = tall - boxDown;
}
// How far above the baseline of the line the item sits.
function raised(items: number, at: number): number {
  const group = mem.readI32(at, I_GROUP), v = mem.readI32(at, I_RAISE);
  if (group === 0) return v;
  const g = items + group - 1;
  return field(styleTable + mem.readI32(g, I_STYLE), A_RAISE) === R_TOP ? v + boxUp - mem.readI32(g, I_ABOVE) : v + mem.readI32(g, I_BELOW) - boxDown;
}

function boxFragment(items: number, at: number, right: number, baseline: number): void {
  const n = nodeTable + mem.readI32(at, I_NODE), s = styleTable + mem.readI32(at, I_STYLE), x = mem.readI32(at, I_X), base = baseline - raised(items, at);
  const top = base - mem.readI32(s, S_ASCENT) - resolve(mem.readI32(s, S_IT), 0);
  const bottom = base + mem.readI32(s, S_DESCENT) + resolve(mem.readI32(s, S_IB), 0);
  if (mem.readI32(n, N_SPAN) > 1) newFragment(n, x, top, right - x, bottom - top, base, 0, 0);
  widen(n, x, top, right, bottom);
}
function widen(n: number, left: number, top: number, right: number, bottom: number): void {
  let l = left, t = top, r = right, b = bottom;
  if (mem.readI32(n, N_W) !== AUTO) {
    const x = mem.readI32(n, N_X), y = mem.readI32(n, N_Y);
    if (x < l) l = x;
    if (y < t) t = y;
    if (x + mem.readI32(n, N_W) > r) r = x + mem.readI32(n, N_W);
    if (y + mem.readI32(n, N_H) > b) b = y + mem.readI32(n, N_H);
  }
  mem.writeI32(n, N_X, l);
  mem.writeI32(n, N_Y, t);
  mem.writeI32(n, N_W, r - l);
  mem.writeI32(n, N_H, b - t);
}

// Lays out the run that starts at `c` inside the block `n`, from (left, top) of its border box. Returns its height.
export function layoutRun(n: number, s: number, c: number, end: number, width: number, height: number, left: number, top: number): number {
  const mark = scratchMark(), items = scratch + mark, stop = collect(items, s, c, end, -1, width, height, 0, false);
  const itemsEnd = scratchMark() - mark, entries = entryRoom(items, itemsEnd);
  for (let i = c; i < stop; i += NODE) {
    const f = mem.readI32(styleOf(i), S_FLAGS);
    if ((f & (F_NONE | F_ABSOLUTE | F_FIXED | F_ATOMIC)) !== 0 || (f & F_INLINE) === 0) i += (mem.readI32(i, N_SPAN) - 1) * NODE; else mem.writeI32(i, N_W, AUTO);
  }
  let y = top, indent = mem.readI32(s, S_INDENT), first = AUTO, last = AUTO, item = 0, piece = 0, line = 0, clamped = AUTO, clampedLast = AUTO;
  const cuts = readCuts(s), linesMax = cuts ? cutsAfter : 0, wide = cuts && cutsWide, dots = cutsDots;
  while (item < itemsEnd) {
    lineItem = item;
    linePiece = piece;
    nextLine(items, itemsEnd, entries, s, width - indent);
    const count = lineCount, opened = mem.readI32(items + item, I_BOX);
    // The height: the strut of the block and every box and atomic box with something on the line.
    boxUp = mem.readI32(s, S_UP);
    boxDown = mem.readI32(s, S_DOWN);
    let groups = false;
    for (let b = opened; b >= 0; b = mem.readI32(items, b + I_BOX)) {
      if (mem.readI32(items, b + I_GROUP) !== 0) { groups = true; mem.writeI32(items, b + I_ABOVE, 0); mem.writeI32(items, b + I_BELOW, 0); }
    }
    for (let b = opened; b >= 0; b = mem.readI32(items, b + I_BOX)) stretchLine(items, items + b);
    for (let k = 0; k < count; k++) {
      const at = items + mem.readI32(entries, k * ENTRY + E_ITEM), kind = mem.readI32(at, I_KIND);
      if (kind === K_TEXT) {
        const text = mem.readI32(nodeTable + mem.readI32(at, I_NODE), N_TEXT), style = styleTable + mem.readI32(at, I_STYLE), e = entries + k * ENTRY;
        if ((mem.readI32(textTable + text * TEXT, T_BITS) & TEXT_LENT) !== 0 && (mem.readI32(style, S_FLAGS) & F_LINE_NORMAL) !== 0
          && lentBetween(text, style, mem.readI32(e, E_FIRST), mem.readI32(e, E_END))) stretchLent(items, mem.readI32(at, I_BOX), style);
      }
      if (kind !== K_OPEN && kind !== K_ATOMIC) continue;
      if (mem.readI32(at, I_GROUP) !== 0) groups = true;
      stretchLine(items, at);
    }
    if (groups) {
      for (let b = opened; b >= 0; b = mem.readI32(items, b + I_BOX)) stretchGroup(items, items + b);
      for (let k = 0; k < count; k++) {
        const at = items + mem.readI32(entries, k * ENTRY + E_ITEM), kind = mem.readI32(at, I_KIND);
        if (kind === K_OPEN || kind === K_ATOMIC) stretchGroup(items, at);
      }
    }
    const tall = lineSolid !== 0 ? boxUp + boxDown : 0, baseline = y + (lineSolid !== 0 ? boxUp : 0);
    if (lineSolid !== 0) { if (first === AUTO) first = baseline; last = baseline; }
    const ends = lineForced || lineItem >= itemsEnd, free = width - indent - lineWidth;
    let x = left + indent + alignShift(s, free, ends);
    for (let b = opened; b >= 0; b = mem.readI32(items, b + I_BOX)) mem.writeI32(items, b + I_X, x);
    // The text the ellipsis goes after: the last one that starts before it, or the first.
    let cutAt = -1;
    const limit = left + width - dots;
    if (tall > 0 && ((lineItem < itemsEnd && line === linesMax - 1) || (wide && lineWidth > width - indent + EPSILON))) {
      for (let k = 0, from = x; k < count; k++) {
        const e = entries + k * ENTRY;
        if (mem.readI32(items, mem.readI32(e, E_ITEM) + I_KIND) === K_TEXT && mem.readI32(e, E_END) > mem.readI32(e, E_FIRST) && (cutAt < 0 || from <= limit)) cutAt = k;
        from += mem.readI32(e, E_WIDTH);
      }
    }
    // A justified line: what each of its spaces is widened by. One that is cut stays as it is.
    let extra = 0, solid = -1;
    if (free > 0 && cutAt < 0 && stretches(s, ends)) {
      solid = lastSolid(items, entries, count);
      let gaps = 0;
      for (let k = 0; k <= solid; k++) gaps += gapsOf(items, entries + k * ENTRY, k < solid);
      if (gaps > 0) extra = Math.floor(free / gaps);
    }
    for (let k = 0; k < count; k++) {
      const e = entries + k * ENTRY, at = items + mem.readI32(e, E_ITEM), kind = mem.readI32(at, I_KIND);
      const w = mem.readI32(e, E_WIDTH) + (extra > 0 && k <= solid ? extra * gapsOf(items, e, k < solid) : 0);
      const node = nodeTable + mem.readI32(at, I_NODE), style = styleTable + mem.readI32(at, I_STYLE);
      if (kind === K_TEXT) {
        if (mem.readI32(e, E_END) > mem.readI32(e, E_FIRST)) {
          const box = mem.readI32(at, I_BOX), base = box < 0 ? baseline : baseline - raised(items, items + box), high = mem.readI32(style, S_ASCENT);
          const deep = mem.readI32(style, S_DESCENT);
          newFragment(node, x, base - high, w, high + deep, base, mem.readI32(e, E_LEAD) !== 0 ? -1 : mem.readI32(e, E_FIRST), mem.readI32(e, E_END));
          if (extra > 0 && k <= solid) stretchFragment(extra);
          if (cutAt >= 0 && k >= cutAt) cutFragment(k > cutAt ? -1 : Math.max(1, limit - x));
          if (box < 0 || mem.readI32(items, box + I_NODE) !== mem.readI32(at, I_NODE)) widen(node, x, base - high, x + w, base + deep);
        }
      } else if (kind === K_OPEN) {
        const edge = resolve(mem.readI32(style, S_IL), width);
        mem.writeI32(at, I_X, x + w - edge);
      } else if (kind === K_CLOSE) {
        boxFragment(items, items + mem.readI32(at, I_BOX), x + resolve(mem.readI32(style, S_IR), width), baseline);
      } else if (kind === K_ATOMIC) {
        const mt = edgeOf(resolve(mem.readI32(style, S_MT), width)), ml = edgeOf(resolve(mem.readI32(style, S_ML), width));
        mem.writeI32(node, N_X, x + ml);
        mem.writeI32(node, N_Y, baseline - raised(items, at) - mem.readI32(at, I_UP) + mt);
        if (cutAt >= 0 && k > cutAt) mem.writeI32(node, N_W, AUTO);
      } else if (kind === K_OUT) placeStatic(node, x, y);
      else if (kind === K_BREAK) {
        // The box of a <br> is that of its letters, as an inline box: not the whole line.
        const box = mem.readI32(at, I_BOX), base = box < 0 ? baseline : baseline - raised(items, items + box);
        widen(node, x, base - mem.readI32(style, S_ASCENT), x, base + mem.readI32(style, S_DESCENT));
      } else widen(node, x, y, x, y + tall);
      x += w;
    }
    if (lineItem < itemsEnd) {
      for (let b = mem.readI32(items + lineItem, I_BOX); b >= 0; b = mem.readI32(items, b + I_BOX)) boxFragment(items, items + b, x, baseline);
    }
    y += tall;
    indent = 0;
    if (tall > 0) line += 1;
    if (line === linesMax && clamped === AUTO && linesMax > 0) { clamped = y; clampedLast = last; }
    item = lineItem;
    piece = linePiece;
  }
  scratchReset(mark);
  relate(n, c, stop);
  runBaseFirst = first;
  runBaseLast = clamped === AUTO ? last : clampedLast;
  return (clamped === AUTO ? y : clamped) - top;
}

// Positions were relative to the block; make those inside inline boxes relative to their parent.
function relate(n: number, c: number, stop: number): void {
  // Backwards, so that a parent still has its position in the block when its children read it.
  for (let i = stop - NODE; i >= c; i -= NODE) {
    const parent = i - mem.readI32(i, N_UP) * NODE;
    if ((mem.readI32(styleOf(i), S_FLAGS) & F_INLINE) !== 0 && mem.readI32(i, N_W) === AUTO) mem.writeI32(i, N_W, 0);
    if (parent === n) continue;
    if ((mem.readI32(styleOf(parent), S_FLAGS) & (F_INLINE | F_ATOMIC)) !== F_INLINE || insideAtomic(parent, n)) continue;
    mem.writeI32(i, N_X, mem.readI32(i, N_X) - mem.readI32(parent, N_X));
    mem.writeI32(i, N_Y, mem.readI32(i, N_Y) - mem.readI32(parent, N_Y));
  }
}
// Boxes inside an atomic box or a hidden one belong to another layout.
function insideAtomic(p: number, n: number): boolean {
  let i = p;
  while (i !== n) {
    const f = mem.readI32(styleOf(i), S_FLAGS);
    if ((f & (F_INLINE | F_ATOMIC)) !== F_INLINE || (f & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) return true;
    i -= mem.readI32(i, N_UP) * NODE;
  }
  return false;
}

// Flex layout (CSS Flexbox 1, §9). Every size is of the border box; the main axis is the width of a row and the height of a
// column. Items live in the scratch stack while the container is laid out.

const ITEM_BYTES = 64;
const Q_NODE = 0, Q_BASE = 4, Q_MIN = 8, Q_MAX = 12, Q_MAIN = 16, Q_BEFORE = 20, Q_AFTER = 24, Q_AUTOS = 28, Q_CROSS = 32, Q_ABOVE = 36, Q_BELOW = 40;
const Q_INSET = 44, Q_FROZEN = 48, Q_ASCENT = 52, Q_ALIGN = 56, Q_ORDER_KEY = 60;
const LINE_BYTES = 16;
const L_FIRST = 0, L_END = 4, L_CROSS = 8, L_ASCENT = 12;
// Automatic margins of an item.
const M_BEFORE = 1, M_AFTER = 2, M_ABOVE = 4, M_BELOW = 8;
// The automatic minimum is never more than the maximum. That of an item whose basis is its own size: it can only matter when the line has to shrink.
const LATE = AUTO;

export function flex(n: number, s: number, w: number, h: number): number {
  const flags = mem.readI32(s, S_FLAGS), column = (flags & F_COLUMN) !== 0, container = mem.readI32(n, N_CONTAINER);
  const top = resolve(mem.readI32(s, S_IT), container), left = resolve(mem.readI32(s, S_IL), container), bottom = resolve(mem.readI32(s, S_IB), container);
  let width = w - left - resolve(mem.readI32(s, S_IR), container);
  if (width < 0) width = 0;
  let height = h === AUTO ? AUTO : h - top - bottom;
  if (h !== AUTO && height < 0) height = 0;
  const main = column ? height : width, wraps = (flags & (F_WRAP | F_WRAP_REVERSE)) !== 0;
  const between = edgeOf(resolve(mem.readI32(s, column ? S_ROW_GAP : S_COLUMN_GAP), main));
  const apart = edgeOf(resolve(mem.readI32(s, column ? S_COLUMN_GAP : S_ROW_GAP), column ? width : height));
  const mark = scratchMark(), end = n + mem.readI32(n, N_SPAN) * NODE, alignItems = field(s, A_ITEMS);
  let count = 0, items = 0, percent = 0, ordered = 0;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c), cf = mem.readI32(cs, S_FLAGS);
    if ((cf & F_NONE) !== 0) continue;
    if ((cf & (F_ABSOLUTE | F_FIXED)) !== 0) { placeStatic(c, left, top); continue; }
    const q = scratchTake(ITEM_BYTES);
    if (count === 0) items = q;
    count += 1;
    if (percentHeight(cs)) percent = B_PERCENT;
    ordered |= mem.readI32(cs, S_ORDER);
    prepare(c, cs, width);
    collectItem(q, c, cs, column, wraps, width, height, alignItems);
  }
  if (percent !== 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | percent);
  if (count === 0) {
    mem.writeI32(n, N_BASE, AUTO);
    mem.writeI32(n, N_LAST, AUTO);
    scratchReset(mark);
    return top + bottom;
  }
  if (ordered !== 0) sortItems(items, count);
  const lines = scratchTake(count * LINE_BYTES);
  let lineCount = 0, widest = 0, crossTotal = 0, i = 0;
  while (i < count) {
    const first = i;
    let sum = 0;
    while (i < count) {
      const q = items + i * ITEM_BYTES, outer = heldSize(q) + mem.readI32(q, Q_BEFORE) + mem.readI32(q, Q_AFTER) + (i > first ? between : 0);
      if (wraps && main !== AUTO && i > first && sum + outer > main) break;
      sum += outer;
      i += 1;
    }
    const used = resolveLine(items, first, i, column, main, between);
    if (used > widest) widest = used;
    const line = lines + lineCount * LINE_BYTES;
    mem.writeI32(line, L_FIRST, first);
    mem.writeI32(line, L_END, i);
    measureCross(items, line, column, width, height);
    crossTotal += mem.readI32(line, L_CROSS) + (lineCount > 0 ? apart : 0);
    lineCount += 1;
  }
  const cross = column ? width : height;
  let start = 0, open = 0, parts = 0;
  if (!wraps) {
    if (cross !== AUTO) { mem.writeI32(lines, L_CROSS, cross); crossTotal = cross; }
  } else if (cross !== AUTO) {
    const free = cross - crossTotal, how = field(s, A_CONTENT);
    if (how === A_STRETCH || how === A_AUTO) {
      if (free > 0) for (let l = 0; l < lineCount; l++) mem.writeI32(lines + l * LINE_BYTES, L_CROSS, mem.readI32(lines, l * LINE_BYTES + L_CROSS) + partAfter(free, lineCount, l + 1));
    } else {
      start = free < 0 && (flags & F_WRAP_REVERSE) !== 0 && (how === A_AROUND || how === A_EVENLY) ? free : spaceStart(how, free, lineCount);
      open = free;
      parts = partsOf(how, free, lineCount);
    }
  }
  const mainSize = main === AUTO ? widest : main, crossSize = cross === AUTO ? crossTotal : cross;
  let at = start, firstBase = AUTO, lastBase = AUTO;
  for (let l = 0; l < lineCount; l++) {
    const line = lines + l * LINE_BYTES, tall = mem.readI32(line, L_CROSS);
    const where = (flags & F_WRAP_REVERSE) !== 0 ? crossSize - at - tall : at;
    placeLine(s, items, line, column, (flags & F_REVERSE) !== 0, (flags & F_WRAP_REVERSE) !== 0, mainSize, where, between, width, height, left, top);
    // The baseline: of the first item aligned to it, or of the one that is first on the screen.
    const from = mem.readI32(line, L_FIRST), to = mem.readI32(line, L_END);
    let chosen = (flags & F_REVERSE) !== 0 ? to - 1 : from;
    for (let k = to - 1; k >= from; k--) if (mem.readI32(items, k * ITEM_BYTES + Q_ALIGN) === A_BASELINE) chosen = k;
    const c = nodeTable + mem.readI32(items, chosen * ITEM_BYTES + Q_NODE), inner = mem.readI32(c, N_BASE);
    const base = mem.readI32(c, N_Y) + (inner === AUTO ? mem.readI32(c, N_H) : inner);
    if (firstBase === AUTO || (flags & F_WRAP_REVERSE) !== 0) firstBase = base;
    if (lastBase === AUTO || (flags & F_WRAP_REVERSE) === 0) lastBase = base;
    at += tall + apart + partAfter(open, parts, l + 1);
  }
  mem.writeI32(n, N_BASE, firstBase);
  mem.writeI32(n, N_LAST, lastBase);
  scratchReset(mark);
  return top + bottom + (column ? mainSize : crossSize);
}

// The same for the common container: one line of plain items that take the size they ask for or grow without reaching a limit.
// AUTO = it is not one, and nothing that was done for it is wrong for the general path.
// Per item: width, height, natural height if it was asked for, the main size it grows from, how much it grows.
const PLAIN = 20;
function plainFlex(n: number, s: number, flags: number, w: number, h: number): number {
  const column = (flags & F_COLUMN) !== 0, top = mem.readI32(s, S_IT) >> 1, left = mem.readI32(s, S_IL) >> 1, inset = top + (mem.readI32(s, S_IB) >> 1);
  let width = w - left - (mem.readI32(s, S_IR) >> 1), height = AUTO;
  if (width < 0) width = 0;
  if (h !== AUTO) height = h > inset ? h - inset : 0;
  const main = column ? height : width, gap = mem.readI32(s, column ? S_ROW_GAP : S_COLUMN_GAP) >> 1, all = field(s, A_ITEMS);
  const mark = scratchMark(), end = n + mem.readI32(n, N_SPAN) * NODE;
  let count = 0, held = 0, cross = 0, grow = 0, shrink = 0, free = 1;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c), cf = mem.readI32(cs, S_FLAGS);
    if ((cf & (F_NONE | F_ABSOLUTE | F_FIXED | F_PLAIN_ITEM)) !== F_PLAIN_ITEM) {
      if ((cf & F_NONE) !== 0) continue;
      scratchReset(mark);
      return AUTO;
    }
    const q = scratchTake(PLAIN), across = (mem.readI32(cs, S_ML) >> 1) + (mem.readI32(cs, S_MR) >> 1), along = (mem.readI32(cs, S_MT) >> 1) + (mem.readI32(cs, S_MB) >> 1);
    const self = field(cs, A_SELF), align = self === A_AUTO ? all : self, basis = resolve(mem.readI32(cs, S_BASIS), main), tall = mem.readI32(cs, S_H) >> 1;
    let own = resolve(mem.readI32(cs, S_W), width);
    mem.writeI32(c, N_CONTAINER, width);
    grow += mem.readF32(cs, S_GROW);
    shrink += mem.readF32(cs, S_SHRINK);
    count += 1;
    if (align === A_BASELINE) { scratchReset(mark); return AUTO; }
    if (column) {
      if (own === AUTO) own = align === A_STRETCH ? width - across : shrinkWidth(c, width - across);
      own = plainClamp(own, cs, S_MIN_W, S_MAX_W, S_IL, S_IR);
      const natural = tall !== AUTO && basis === AUTO ? AUTO : naturalHeight(c, own);
      let from = basis !== AUTO ? basis : tall !== AUTO ? tall : natural, size = 0;
      if (basis === AUTO) size = plainClamp(from, cs, S_MIN_H, S_MAX_H, S_IT, S_IB);
      else {
        from = overEdges(from, cs, S_IT, S_IB);
        size = heldOver(from, tall !== AUTO && tall < natural ? tall : natural, cs, cf, S_MIN_H, S_MAX_H, S_IT, S_IB);
      }
      mem.writeI32(q, 12, from);
      mem.writeI32(q, 0, own);
      mem.writeI32(q, 4, size);
      mem.writeI32(q, 8, natural);
      held += size + along;
      if (own + across > cross) cross = own + across;
      continue;
    }
    if (basis !== AUTO) {
      const from = overEdges(basis, cs, S_IL, S_IR);
      mem.writeI32(q, 12, from);
      own = heldOver(from, leastWidth(c, own, AUTO, false), cs, cf, S_MIN_W, S_MAX_W, S_IL, S_IR);
    } else {
      if (own === AUTO) { sizes(c); own = mem.readI32(c, N_MAX); }
      mem.writeI32(q, 12, own);
      own = plainClamp(own, cs, S_MIN_W, S_MAX_W, S_IL, S_IR);
    }
    mem.writeI32(q, 0, own);
    held += own + across;
    if (align !== A_START) free = 0;
  }
  if (count === 0) {
    mem.writeI32(n, N_BASE, AUTO);
    mem.writeI32(n, N_LAST, AUTO);
    mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_FREE);
    scratchReset(mark);
    return inset;
  }
  held += gap * (count - 1);
  let rest = main === AUTO ? 0 : main - held;
  const how = field(s, A_JUSTIFY);
  if (rest > 0 && grow > 0) {
    rest = growPlain(n, end, scratch + mark, column, rest, grow);
    held = main - rest;
  }
  if (rest < 0 && (shrink > 0 || rest === AUTO)) { scratchReset(mark); return AUTO; }
  if (column) { if (how !== A_START || grow > 0 || shrink > 0) free = 0; }
  else {
    // The heights, and the line.
    let q = scratch + mark;
    for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
      const cs = styleOf(c);
      if ((mem.readI32(cs, S_FLAGS) & F_NONE) !== 0) continue;
      const own = mem.readI32(q, 0), tall = mem.readI32(cs, S_H) >> 1, along = (mem.readI32(cs, S_MT) >> 1) + (mem.readI32(cs, S_MB) >> 1);
      let size = tall, natural = AUTO;
      if (tall === AUTO) {
        const self = field(cs, A_SELF);
        if (height !== AUTO && (self === A_AUTO ? all : self) === A_STRETCH) size = height - along;
        else { natural = naturalHeight(c, own); size = natural; }
      }
      mem.writeI32(q, 8, natural);
      size = plainClamp(size, cs, S_MIN_H, S_MAX_H, S_IT, S_IB);
      mem.writeI32(q, 4, size);
      if (size + along > cross) cross = size + along;
      q += PLAIN;
    }
  }
  const line = column ? width : height !== AUTO ? height : cross;
  let at = spaceStart(how, rest, count), base = AUTO, last = scratch + mark;
  const parts = partsOf(how, rest, count);
  let k = 0;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c), cf = mem.readI32(cs, S_FLAGS);
    if ((cf & F_NONE) !== 0) continue;
    const self = field(cs, A_SELF), align = self === A_AUTO ? all : self, own = mem.readI32(last, 0), ml = mem.readI32(cs, S_ML) >> 1, mt = mem.readI32(cs, S_MT) >> 1;
    const mr = mem.readI32(cs, S_MR) >> 1, mb = mem.readI32(cs, S_MB) >> 1, tall = mem.readI32(cs, S_H) >> 1;
    const natural = mem.readI32(last, 8);
    let size = mem.readI32(last, 4);
    last += PLAIN;
    if (!column && tall === AUTO && align === A_STRETCH) size = plainClamp(line - mt - mb, cs, S_MIN_H, S_MAX_H, S_IT, S_IB);
    const spare = column ? line - own - ml - mr : line - size - mt - mb, shift = align === A_CENTER ? spare >> 1 : align === A_END ? spare : 0;
    settle(c, own, natural !== AUTO && size === natural && !needsHeight(c) ? AUTO : size);
    const x = left + ml + (column ? shift : at), y = top + mt + (column ? at : shift);
    if ((cf & F_RELATIVE) === 0) { mem.writeI32(c, N_X, x); mem.writeI32(c, N_Y, y); } else place(c, cs, x, y, width, height);
    if (base === AUTO) { const inner = mem.readI32(c, N_BASE); base = mem.readI32(c, N_Y) + (inner === AUTO ? size : inner); }
    k += 1;
    at += gap + partAfter(rest, parts, k) + (column ? size + mt + mb : own + ml + mr);
  }
  mem.writeI32(n, N_BASE, base);
  mem.writeI32(n, N_LAST, base);
  if (free !== 0 && (mem.readI32(n, N_BITS) & B_OUTSIDE) === 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_FREE);
  scratchReset(mark);
  return inset + (column ? (main === AUTO ? held : main) : line);
}
// Shares the free space of the line, `rest` with the items at the size they ask for. Returns what is left, or AUTO if an item
// reaches a limit.
// Space is shared out in whole units, and all of it. What items grow or shrink goes from the last item to the first, each taking its part of
// what is still left; the space around items and lines ends, after each one, at the nearest unit to where it would.
function nearest(units: number): number { return units < 0 ? -Math.floor(0.5 - units) : Math.floor(units + 0.5); }
function growPlain(n: number, end: number, first: number, column: boolean, rest: number, factors: number): number {
  if (factors < 1) return AUTO;
  let q = first, free = rest;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c);
    if ((mem.readI32(cs, S_FLAGS) & F_NONE) !== 0) continue;
    if (mem.readF32(cs, S_GROW) > 0) {
      const spare = mem.readI32(q, column ? 4 : 0) - mem.readI32(q, 12);
      if (spare < 0) return AUTO;
      free += spare;
    }
    mem.writeF32(q, 16, mem.readF32(cs, S_GROW));
    q += PLAIN;
  }
  let left = free, factorsLeft = factors;
  for (q -= PLAIN; q >= first; q -= PLAIN) {
    const factor = mem.readF32(q, 16);
    if (factor <= 0) continue;
    const part = factorsLeft > 0 ? nearest(left * factor / factorsLeft) : 0;
    left -= part;
    factorsLeft -= factor;
    mem.writeI32(q, 12, mem.readI32(q, 12) + part);
  }
  q = first;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c);
    if ((mem.readI32(cs, S_FLAGS) & F_NONE) !== 0) continue;
    const factor = mem.readF32(cs, S_GROW);
    if (factor > 0) {
      const at = column ? 4 : 0, size = mem.readI32(q, 12), high = mem.readI32(cs, column ? S_MAX_H : S_MAX_W) >> 1;
      if (size < mem.readI32(q, at) || (high >= 0 && size > high)) return AUTO;
      mem.writeI32(q, at, size);
    }
    q += PLAIN;
  }
  return left;
}
function overEdges(v: number, s: number, near: number, far: number): number {
  const edges = (mem.readI32(s, near) >> 1) + (mem.readI32(s, far) >> 1);
  return v < edges ? edges : v;
}
// The size an item with a basis asks for. `content` is its automatic minimum.
function heldOver(from: number, content: number, s: number, flags: number, min: number, max: number, near: number, far: number): number {
  const high = mem.readI32(s, max) >> 1;
  let low = mem.readI32(s, min) >> 1;
  if (low === AUTO) low = (flags & F_CLIPS) !== 0 ? 0 : high >= 0 && high < content ? high : content;
  return clampSize(from, overEdges(low, s, near, far), high);
}
function plainClamp(v: number, s: number, min: number, max: number, near: number, far: number): number {
  const high = mem.readI32(s, max) >> 1, low = mem.readI32(s, min) >> 1, edges = (mem.readI32(s, near) >> 1) + (mem.readI32(s, far) >> 1);
  let r = high >= 0 && v > high ? high : v;
  if (r < low) r = low;
  return r < edges ? edges : r;
}

// Whether the height a box has inside is only one that its own limits gave it: its contents do not go by it.
function onlyLimited(n: number, inside: number): boolean {
  const s = styleOf(n), tall = overEnds(n, s, 0) + inside;
  if (mem.readI32(s, S_H) >> 1 !== AUTO || mem.readF32(s, S_RATIO) > 0) return false;
  if ((mem.readI32(s, S_FLAGS) & (F_ABSOLUTE | F_FIXED)) !== 0 && mem.readI32(s, S_TOP) >> 1 !== AUTO && mem.readI32(s, S_BOTTOM) >> 1 !== AUTO) return false;
  return tall === resolveTall(n, s, mem.readI32(s, S_MIN_H), AUTO) || tall === resolveTall(n, s, mem.readI32(s, S_MAX_H), AUTO);
}
// Reads the style of an item: its basis, its limits, its margins.
function collectItem(q: number, c: number, cs: number, column: boolean, wraps: boolean, width: number, height: number, alignItems: number): void {
  const ml = resolve(mem.readI32(cs, S_ML), width), mr = resolve(mem.readI32(cs, S_MR), width), mt = resolve(mem.readI32(cs, S_MT), width), mb = resolve(mem.readI32(cs, S_MB), width);
  const before = column ? mt : ml, after = column ? mb : mr, above = column ? ml : mt, below = column ? mr : mb;
  let align = field(cs, A_SELF);
  if (align === A_AUTO) align = alignItems;
  mem.writeI32(q, Q_NODE, c - nodeTable);
  mem.writeI32(q, Q_BEFORE, edgeOf(before));
  mem.writeI32(q, Q_AFTER, edgeOf(after));
  mem.writeI32(q, Q_ABOVE, edgeOf(above));
  mem.writeI32(q, Q_BELOW, edgeOf(below));
  mem.writeI32(q, Q_AUTOS, (before === AUTO ? M_BEFORE : 0) | (after === AUTO ? M_AFTER : 0) | (above === AUTO ? M_ABOVE : 0) | (below === AUTO ? M_BELOW : 0));
  mem.writeI32(q, Q_ORDER_KEY, mem.readI32(cs, S_ORDER));
  mem.writeI32(q, Q_ASCENT, AUTO);
  const ratio = mem.readF32(cs, S_RATIO) > 0, clips = clipsContents(cs), room = width - edgeOf(ml) - edgeOf(mr);
  if (column) {
    const inset = resolve(mem.readI32(cs, S_IT), width) + resolve(mem.readI32(cs, S_IB), width);
    const own = resolveTall(c, cs, mem.readI32(cs, S_H), height), said = resolve(mem.readI32(cs, S_W), width) !== AUTO;
    const filled = !said && align === A_STRETCH && above !== AUTO && below !== AUTO && !wraps && !(ratio && own > FIT_CONTENT);
    const wide = filled ? edgedWidth(c, cs, room, width, room) : widthIn(c, cs, width, room, height, false);
    if (said && align === A_STRETCH) align = A_START;
    if (align === A_STRETCH && ratio && own > FIT_CONTENT) align = A_START;
    let base = resolveTall(c, cs, mem.readI32(cs, S_BASIS), height), min = resolveTall(c, cs, mem.readI32(cs, S_MIN_H), height);
    const fromOwn = base === AUTO;
    if (fromOwn) base = own;
    if (base <= FIT_CONTENT) base = ratio ? ratioHeight(c, cs, wide) : naturalHeight(c, wide);
    const max = resolveTall(c, cs, mem.readI32(cs, S_MAX_H), height);
    if (min <= FIT_CONTENT) {
      if (clips) min = inset;
      else if (fromOwn && own > FIT_CONTENT) min = LATE;
      else { min = ratio && (mem.readI32(cs, S_FLAGS) & F_YIELDS) !== 0 ? ratioHeight(c, cs, wide) : naturalHeight(c, wide); if (own > FIT_CONTENT && own < min) min = own; if (max >= 0 && max < min) min = max; }
    }
    if (min !== LATE && min < inset) min = inset;
    mem.writeI32(q, Q_CROSS, wide);
    writeSizes(q, base < inset ? inset : base, min, max, inset, align);
    return;
  }
  const inset = resolve(mem.readI32(cs, S_IL), width) + resolve(mem.readI32(cs, S_IR), width), word = mem.readI32(cs, S_W);
  let own = usedWidth(c, word, width, room), base = resolve(mem.readI32(cs, S_BASIS), width), definite = AUTO, stretched = false;
  if (ratio) {
    if (own !== AUTO && word <= FIT_CONTENT * 2) own = widthByRatio(c, cs, own, room, height);
    definite = resolveTall(c, cs, mem.readI32(cs, S_H), height);
    if (definite === AUTO && align === A_STRETCH && height !== AUTO && !wraps && mt !== AUTO && mb !== AUTO && !onlyLimited(c - mem.readI32(c, N_UP) * NODE, height)) { definite = height - mt - mb; stretched = true; }
    if (definite > FIT_CONTENT) definite = clampSize(definite, resolveTall(c, cs, mem.readI32(cs, S_MIN_H), height), resolveTall(c, cs, mem.readI32(cs, S_MAX_H), height));
  }
  const fromOwn = base === AUTO;
  if (fromOwn) base = own;
  else if (base > FIT_CONTENT && tables !== undefined) base = withBeyond(c, base, false);
  if (base <= FIT_CONTENT) {
    if (definite > FIT_CONTENT) base = ratioWidth(c, cs, definite);
    else if (ratio && base === AUTO) { sizes(c); base = widthByRatio(c, cs, mem.readI32(c, N_MAX), room, height); }
    else { sizes(c); base = mem.readI32(c, base === MIN_CONTENT ? N_MIN : N_MAX) + percentSides(c); }
  }
  const max = usedWidth(c, mem.readI32(cs, S_MAX_W), width, width);
  let min = usedWidth(c, mem.readI32(cs, S_MIN_W), width, width);
  if (min === AUTO) {
    if (clips) min = inset;
    else if (fromOwn && own > FIT_CONTENT) min = LATE;
    else { min = leastWidth(c, own, ratio && definite > FIT_CONTENT ? ratioWidth(c, cs, definite) : AUTO, stretched); if (ratio && definite <= FIT_CONTENT) min = byLimits(c, cs, min, height); if (max >= 0 && max < min) min = max; }
  }
  if (min !== LATE && min < inset) min = inset;
  writeSizes(q, base < inset ? inset : base, min, max, inset, align);
}
// RATIO: its width by its height, or AUTO. STRETCHED: the height comes from the line, and then the contents do not make it wider than that.
function leastWidth(c: number, own: number, ratio: number, stretched: boolean): number {
  sizes(c);
  const s = styleOf(c);
  // A picture takes its own there, however little it asks of what is around it.
  const picture = (mem.readI32(s, S_FLAGS) & F_YIELDS) !== 0, v = mem.readI32(c, picture ? N_MAX : N_MIN) + percentSides(c);
  if (own > FIT_CONTENT) return own < v ? own : v;
  if (ratio === AUTO) return v;
  return ratio < v ? (stretched || picture ? ratio : v) : picture && mem.readI32(rareOf(s), RARE_NATURAL) > 0 ? ratio : v;
}
function writeSizes(q: number, base: number, min: number, max: number, inset: number, align: number): void {
  mem.writeI32(q, Q_BASE, base);
  mem.writeI32(q, Q_MIN, min);
  mem.writeI32(q, Q_MAX, max);
  mem.writeI32(q, Q_INSET, inset);
  mem.writeI32(q, Q_ALIGN, align);
}
// The hypothetical main size.
function heldSize(q: number): number { return clampSize(mem.readI32(q, Q_BASE), mem.readI32(q, Q_MIN), mem.readI32(q, Q_MAX)); }

// Stable, by the `order` property.
function sortItems(items: number, count: number): void {
  const spare = scratchTake(ITEM_BYTES);
  for (let i = 1; i < count; i++) {
    const key = mem.readI32(items, i * ITEM_BYTES + Q_ORDER_KEY);
    let j = i;
    while (j > 0 && mem.readI32(items, (j - 1) * ITEM_BYTES + Q_ORDER_KEY) > key) j -= 1;
    if (j === i) continue;
    copyItem(spare, items + i * ITEM_BYTES);
    for (let k = i; k > j; k--) copyItem(items + k * ITEM_BYTES, items + (k - 1) * ITEM_BYTES);
    copyItem(items + j * ITEM_BYTES, spare);
  }
}
function copyItem(to: number, from: number): void { for (let b = 0; b < ITEM_BYTES; b += 4) mem.writeI32(to, b, mem.readI32(from, b)); }

// The main sizes of a line (§9.7). Returns what the line takes with its margins and gaps.
function resolveLine(items: number, first: number, end: number, column: boolean, main: number, between: number): number {
  let edges = between * (end - first - 1), held = 0;
  for (let i = first; i < end; i++) {
    const q = items + i * ITEM_BYTES;
    edges += mem.readI32(q, Q_BEFORE) + mem.readI32(q, Q_AFTER);
    held += heldSize(q);
  }
  const room = main === AUTO ? held : main - edges, grows = held < room;
  if (held === room) {
    for (let i = first; i < end; i++) mem.writeI32(items, i * ITEM_BYTES + Q_MAIN, heldSize(items + i * ITEM_BYTES));
    return edges + held;
  }
  let fixed = 0, factors = 0, open = 0, bases = 0;
  for (let i = first; i < end; i++) {
    const q = items + i * ITEM_BYTES, c = nodeTable + mem.readI32(q, Q_NODE), cs = styleOf(c), factor = mem.readF32(cs, grows ? S_GROW : S_SHRINK);
    if (!grows && factor > 0 && mem.readI32(q, Q_MIN) === LATE) lateMinimum(q, c, column);
    const base = mem.readI32(q, Q_BASE), size = heldSize(q);
    if (factor === 0 || (grows ? base > size : base < size)) {
      mem.writeI32(q, Q_MAIN, size);
      mem.writeI32(q, Q_FROZEN, 1);
      fixed += size;
    } else {
      mem.writeI32(q, Q_FROZEN, 0);
      open += 1;
      factors += factor;
      bases += base;
    }
  }
  const initial = room - fixed - bases;
  while (open > 0) {
    let free = room - fixed, weight = 0;
    factors = 0;
    for (let i = first; i < end; i++) {
      const q = items + i * ITEM_BYTES;
      if (mem.readI32(q, Q_FROZEN) !== 0) continue;
      const cs = styleOf(nodeTable + mem.readI32(q, Q_NODE)), factor = mem.readF32(cs, grows ? S_GROW : S_SHRINK), base = mem.readI32(q, Q_BASE);
      free -= base;
      factors += factor;
      weight += grows ? factor : factor * (base - mem.readI32(q, Q_INSET));
    }
    if (factors < 1) {
      const part = (initial * factors) | 0;
      if (grows ? part < free : part > free) free = part;
    }
    let violation = 0, left = free, weightLeft = weight;
    for (let i = end - 1; i >= first; i--) {
      const q = items + i * ITEM_BYTES;
      if (mem.readI32(q, Q_FROZEN) !== 0) continue;
      const cs = styleOf(nodeTable + mem.readI32(q, Q_NODE)), factor = mem.readF32(cs, grows ? S_GROW : S_SHRINK), base = mem.readI32(q, Q_BASE);
      const part = grows ? factor : factor * (base - mem.readI32(q, Q_INSET));
      const share = weightLeft > 0 ? nearest(left * part / weightLeft) : 0, wanted = base + share, size = clampSize(wanted, mem.readI32(q, Q_MIN), mem.readI32(q, Q_MAX));
      left -= share;
      weightLeft -= part;
      mem.writeI32(q, Q_MAIN, size);
      violation += size - wanted;
      mem.writeI32(q, Q_FROZEN, size > wanted ? 2 : size < wanted ? 3 : 0);
    }
    // Freeze all, those raised to their minimum, or those cut to their maximum.
    for (let i = first; i < end; i++) {
      const q = items + i * ITEM_BYTES, state = mem.readI32(q, Q_FROZEN);
      if (state === 1) continue;
      if (violation === 0 || (violation > 0 && state === 2) || (violation < 0 && state === 3)) {
        mem.writeI32(q, Q_FROZEN, 1);
        fixed += mem.readI32(q, Q_MAIN);
        open -= 1;
      } else mem.writeI32(q, Q_FROZEN, 0);
    }
  }
  return edges + fixed;
}
function lateMinimum(q: number, c: number, column: boolean): void {
  const own = mem.readI32(q, Q_BASE);
  let v = 0;
  if (column) { v = naturalHeight(c, mem.readI32(q, Q_CROSS)); if (own < v) v = own; } else v = leastWidth(c, own, AUTO, false);
  const max = mem.readI32(q, Q_MAX);
  mem.writeI32(q, Q_MIN, max >= 0 && max < v ? max : v);
}

// The cross sizes of the items of a line and of the line itself.
function measureCross(items: number, line: number, column: boolean, width: number, height: number): void {
  const end = mem.readI32(line, L_END);
  let cross = 0, up = 0, down = 0;
  for (let i = mem.readI32(line, L_FIRST); i < end; i++) {
    const q = items + i * ITEM_BYTES, c = nodeTable + mem.readI32(q, Q_NODE);
    let size = mem.readI32(q, Q_CROSS);
    if (!column) {
      const cs = styleOf(c), w = mem.readI32(q, Q_MAIN), min = resolveTall(c, cs, mem.readI32(cs, S_MIN_H), height), max = resolveTall(c, cs, mem.readI32(cs, S_MAX_H), height);
      const inset = resolve(mem.readI32(cs, S_IT), width) + resolve(mem.readI32(cs, S_IB), width);
      size = resolveTall(c, cs, mem.readI32(cs, S_H), height);
      if (size > FIT_CONTENT) { if (mem.readI32(q, Q_ALIGN) === A_STRETCH) mem.writeI32(q, Q_ALIGN, A_START); }
      else if (mem.readF32(cs, S_RATIO) > 0) {
        size = ratioHeight(c, cs, w);
        if (min === AUTO && !clipsContents(cs)) { const natural = naturalHeight(c, w); if (natural > size) size = natural; }
      } else size = naturalHeight(c, w);
      size = clampSize(size, min, max);
      if (size < inset) size = inset;
      mem.writeI32(q, Q_CROSS, size);
      // The baseline is known only after the inside is laid out.
      if (mem.readI32(q, Q_ALIGN) === A_BASELINE && size !== naturalHeight(c, w)) settle(c, w, size);
    }
    const above = mem.readI32(q, Q_ABOVE), below = mem.readI32(q, Q_BELOW);
    if (!column && mem.readI32(q, Q_ALIGN) === A_BASELINE) {
      const inner = mem.readI32(c, N_BASE), base = above + (inner === AUTO ? size : inner);
      mem.writeI32(q, Q_ASCENT, base);
      if (base > up) up = base;
      if (above + size + below - base > down) down = above + size + below - base;
    } else if (above + size + below > cross) cross = above + size + below;
  }
  if (up + down > cross) cross = up + down;
  mem.writeI32(line, L_CROSS, cross);
  mem.writeI32(line, L_ASCENT, up);
}

function spaceStart(how: number, free: number, count: number): number {
  if (how === A_CENTER) return free >> 1;
  if (how === A_END) return free;
  if (free <= 0) return 0;
  if (how === A_AROUND) return (free / (count * 2)) | 0;
  if (how === A_SAFE_END) return free;
  return how === A_EVENLY ? (free / (count + 1)) | 0 : 0;
}
// Into how many equal parts the space goes, one after each item, 0 = there is none; and the part after the item `k`, the first being 1.
function partsOf(how: number, free: number, count: number): number {
  return free <= 0 ? 0 : how === A_BETWEEN ? count - 1 : how === A_AROUND ? count : how === A_EVENLY ? count + 1 : 0;
}
function partAfter(free: number, parts: number, k: number): number { return parts <= 0 ? 0 : nearest(free * k / parts) - nearest(free * (k - 1) / parts); }
function spaceBetween(how: number, free: number, count: number): number {
  const parts = partsOf(how, free, count);
  return parts <= 0 ? 0 : (free / parts) | 0;
}

function placeLine(s: number, items: number, line: number, column: boolean, reverse: boolean, flipped: boolean, mainSize: number, where: number, between: number, width: number, height: number, left: number, top: number): void {
  const first = mem.readI32(line, L_FIRST), end = mem.readI32(line, L_END), tall = mem.readI32(line, L_CROSS);
  let free = mainSize - between * (end - first - 1), autos = 0;
  for (let i = first; i < end; i++) {
    const q = items + i * ITEM_BYTES, a = mem.readI32(q, Q_AUTOS);
    free -= mem.readI32(q, Q_MAIN) + mem.readI32(q, Q_BEFORE) + mem.readI32(q, Q_AFTER);
    if ((a & M_BEFORE) !== 0) autos += 1;
    if ((a & M_AFTER) !== 0) autos += 1;
  }
  const shares = free > 0 ? autos : 0, how = autos > 0 && free > 0 ? A_START : field(s, A_JUSTIFY);
  let at = free < 0 && reverse && (how === A_AROUND || how === A_EVENLY) ? free : spaceStart(how, free, end - first);
  const parts = partsOf(how, free, end - first);
  let k = 0;
  for (let i = first; i < end; i++) {
    const q = items + i * ITEM_BYTES, c = nodeTable + mem.readI32(q, Q_NODE), cs = styleOf(c), autosOf = mem.readI32(q, Q_AUTOS);
    const size = mem.readI32(q, Q_MAIN), above = mem.readI32(q, Q_ABOVE), below = mem.readI32(q, Q_BELOW);
    let align = mem.readI32(q, Q_ALIGN), cross = mem.readI32(q, Q_CROSS);
    at += mem.readI32(q, reverse ? Q_AFTER : Q_BEFORE) + ((autosOf & (reverse ? M_AFTER : M_BEFORE)) !== 0 ? partAfter(free, shares, (k += 1)) : 0);
    if (align === A_STRETCH && (autosOf & (M_ABOVE | M_BELOW)) === 0) {
      cross = tall - above - below;
      if (column) cross = edgedWidth(c, cs, cross, width, width);
      else {
        cross = clampSize(cross, resolveTall(c, cs, mem.readI32(cs, S_MIN_H), height), resolveTall(c, cs, mem.readI32(cs, S_MAX_H), height));
        const inset = resolve(mem.readI32(cs, S_IT), width) + resolve(mem.readI32(cs, S_IB), width);
        if (cross < inset) cross = inset;
      }
    }
    const rest = tall - above - below - cross;
    let shift = above;
    if ((autosOf & (M_ABOVE | M_BELOW)) !== 0) {
      if ((autosOf & M_ABOVE) !== 0 && rest > 0) shift += (autosOf & M_BELOW) !== 0 ? rest >> 1 : rest;
    } else if (align === A_BASELINE && !column) shift += mem.readI32(line, L_ASCENT) - mem.readI32(q, Q_ASCENT);
    else {
      if (flipped) align = align === A_END ? A_START : align === A_CENTER ? A_CENTER : A_END;
      if (align === A_CENTER) shift += rest >> 1;
      else if (align === A_END) shift += rest;
    }
    const w = column ? cross : size, h = column ? size : cross;
    // A height that is only the natural one stays natural, so nothing has to be laid out again.
    settle(c, w, resolveTall(c, cs, mem.readI32(cs, S_H), height) === AUTO && !needsHeight(c) && h === naturalHeight(c, w) ? AUTO : h);
    const from = reverse ? mainSize - at - size : at;
    place(c, cs, left + (column ? where + shift : from), top + (column ? from : where + shift), width, height);
    at += size + mem.readI32(q, reverse ? Q_BEFORE : Q_AFTER) + ((autosOf & (reverse ? M_BEFORE : M_AFTER)) !== 0 ? partAfter(free, shares, (k += 1)) : 0) + between + partAfter(free, parts, i - first + 1);
  }
}
// Percentages of the children read a stretched height as definite.
function needsHeight(c: number): boolean { return (mem.readI32(c, N_BITS) & B_PERCENT) !== 0; }

// Grid. The items are measured here; which cells they take and how wide the tracks are is `grid-tracks`.

let gridItems = 0, gridItemCount = 0;
// Collects the items of a grid and gives each its cells. ROOM: the content width, AUTO for an intrinsic size. Returns how many times the repeated columns fit.
function openGrid(n: number, s: number, g: number, room: number, tall: number, columnGap: number, rowGap: number): number {
  const end = n + mem.readI32(n, N_SPAN) * NODE, across = g + GRID_COLUMNS, along = g + GRID_ROWS;
  const times = repeatTimes(across, room, columnGap), rowTimes = repeatTimes(along, tall, rowGap);
  const columns = Math.max(templateCount(across, times), mem.readI32(g, GRID_AREA_COLUMNS)), rows = Math.max(templateCount(along, rowTimes), mem.readI32(g, GRID_AREA_ROWS));
  const alignItems = field(s, A_ITEMS), justifyItems = mem.readI32(g, GRID_JUSTIFY), flow = mem.readI32(g, GRID_FLOW);
  let count = 0, items = 0, ordered = 0;
  for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    const cs = styleOf(c);
    if ((mem.readI32(cs, S_FLAGS) & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) continue;
    const q = scratchTake(GRID_ITEM), r = rareOf(cs), self = field(cs, A_SELF), justify = field(cs, A_JUSTIFY_SELF), x = mem.readI32(r, RARE_PLACE_X), y = mem.readI32(r, RARE_PLACE_Y);
    if (count === 0) items = q;
    count += 1;
    ordered |= mem.readI32(cs, S_ORDER);
    mem.writeI32(q, GI_NODE, c - nodeTable);
    mem.writeI32(q, GI_ORDER, mem.readI32(cs, S_ORDER));
    mem.writeI32(q, GI_ALIGN, self === A_AUTO ? alignItems : self);
    mem.writeI32(q, GI_JUSTIFY, justify === A_AUTO ? justifyItems : justify);
    mem.writeI32(q, GI_SHIM, 0);
    mem.writeI32(q, GI_SOLID, 0);
    placeAcross(q, GI_COLUMN, x & 65535, x >>> 16, columns);
    placeAcross(q, GI_ROW, y & 65535, y >>> 16, rows);
  }
  if (ordered !== 0) sortGrid(items, count);
  placeItems(items, count, (flow & 1) !== 0, (flow & 2) !== 0, columns, rows);
  gridItems = items;
  gridItemCount = count;
  return times;
}
function sortGrid(items: number, count: number): void {
  const spare = scratchTake(GRID_ITEM);
  for (let i = 1; i < count; i++) {
    const key = mem.readI32(items, i * GRID_ITEM + GI_ORDER);
    let j = i;
    while (j > 0 && mem.readI32(items, (j - 1) * GRID_ITEM + GI_ORDER) > key) j -= 1;
    if (j === i) continue;
    mem.copy(spare, items + i * GRID_ITEM, GRID_ITEM);
    for (let k = i; k > j; k--) mem.copy(items + k * GRID_ITEM, items + (k - 1) * GRID_ITEM, GRID_ITEM);
    mem.copy(items + j * GRID_ITEM, spare, GRID_ITEM);
  }
}
// What the items ask of the columns.
function askColumns(items: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const q = items + i * GRID_ITEM, c = nodeTable + mem.readI32(q, GI_NODE), cs = styleOf(c), edges = fixedMargins(cs), small = contribution(c, cs, true) + edges;
    const floor = fixedSides(cs) + edges, own = besideSides(cs, mem.readI32(cs, S_W)), min = usedWidth(c, mem.readI32(cs, S_MIN_W), AUTO, 0);
    let least = small, bare = 0;
    if (own === AUTO) {
      if (min !== AUTO) least = Math.max(floor, min + edges);
      else if (clipsContents(cs)) least = floor;
      else bare = 1;
    }
    // A picture that is told to be no wider than its place gives way.
    if (mem.readI32(cs, S_PICTURE) !== 0 && (mem.readI32(cs, S_MAX_W) & 1) !== 0) { least = floor; bare = 0; }
    mem.writeI32(q, GI_LEAST, least);
    mem.writeI32(q, GI_SMALL, small);
    mem.writeI32(q, GI_MOST, contribution(c, cs, false) + edges);
    mem.writeI32(q, GI_FLOOR, floor);
    mem.writeI32(q, GI_BARE, bare);
  }
}
// The min-content and max-content widths of the contents.
let gridLeast = 0, gridMost = 0;
function gridSizes(n: number, s: number): void {
  const mark = scratchMark(), g = gridTable + mem.readI32(rareOf(s), RARE_GRID), gap = resolveFixed(mem.readI32(s, S_COLUMN_GAP));
  const times = openGrid(n, s, g, AUTO, AUTO, gap, 0), items = gridItems, count = gridItemCount, columns = columnCount, before = columnsBefore, tracks = scratchTake(columns * TRACK);
  askColumns(items, count);
  openTracks(tracks, columns, g + GRID_COLUMNS, before, times, AUTO, items, count, GI_COLUMN);
  sizeTracks(tracks, columns, items, count, GI_COLUMN, MIN_CONTENT, gap, false);
  const least = tracksSize(tracks, columns, gap);
  openTracks(tracks, columns, g + GRID_COLUMNS, before, times, AUTO, items, count, GI_COLUMN);
  sizeTracks(tracks, columns, items, count, GI_COLUMN, AUTO, gap, false);
  gridMost = tracksSize(tracks, columns, gap);
  gridLeast = least;
  scratchReset(mark);
}

function grid(n: number, s: number, w: number, h: number): number {
  const container = mem.readI32(n, N_CONTAINER), top = resolve(mem.readI32(s, S_IT), container), left = resolve(mem.readI32(s, S_IL), container), bottom = resolve(mem.readI32(s, S_IB), container);
  const width = Math.max(0, w - left - resolve(mem.readI32(s, S_IR), container)), height = h === AUTO ? AUTO : Math.max(0, h - top - bottom);
  const mark = scratchMark(), end = n + mem.readI32(n, N_SPAN) * NODE, g = gridTable + mem.readI32(rareOf(s), RARE_GRID), across = g + GRID_COLUMNS, along = g + GRID_ROWS;
  if ((mem.readI32(n, N_BITS) & B_OUTSIDE) !== 0) {
    for (let c = n + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) if ((mem.readI32(styleOf(c), S_FLAGS) & (F_ABSOLUTE | F_FIXED)) !== 0) placeStatic(c, left, top);
  }
  const columnGap = edgeOf(resolve(mem.readI32(s, S_COLUMN_GAP), width));
  let rowGap = edgeOf(resolve(mem.readI32(s, S_ROW_GAP), height));
  const times = openGrid(n, s, g, width, height, columnGap, rowGap), items = gridItems, count = gridItemCount, columns = columnCount, rows = rowCount, above = rowsBefore;
  const rowTimes = repeatTimes(along, height, rowGap), tracks = scratchTake(columns * TRACK), lines = scratchTake(rows * TRACK), justify = field(s, A_JUSTIFY), content = field(s, A_CONTENT);
  openTracks(tracks, columns, across, columnsBefore, times, width, items, count, GI_COLUMN);
  askColumns(items, count);
  sizeTracks(tracks, columns, items, count, GI_COLUMN, width, columnGap, justify === A_STRETCH);
  const freeX = width - tracksSize(tracks, columns, columnGap), liveX = liveTracks(tracks, 0, columns);
  placeTracks(tracks, columns, spaceStart(justify, freeX, liveX), columnGap + spaceBetween(justify, freeX, liveX));

  // The widths, and what the items ask of the rows.
  openTracks(lines, rows, along, above, rowTimes, height, items, count, GI_ROW);
  let baselines = false;
  for (let i = 0; i < count; i++) {
    const q = items + i * GRID_ITEM, c = nodeTable + mem.readI32(q, GI_NODE), cs = styleOf(c), area = areaSize(tracks, mem.readI32(q, GI_COLUMN), mem.readI32(q, GI_COLUMNS));
    prepare(c, cs, area);
    const ml = resolve(mem.readI32(cs, S_ML), area), mr = resolve(mem.readI32(cs, S_MR), area), mt = resolve(mem.readI32(cs, S_MT), area), mb = resolve(mem.readI32(cs, S_MB), area);
    const room = Math.max(0, area - edgeOf(ml) - edgeOf(mr)), own = resolveTall(c, cs, mem.readI32(cs, S_H), AUTO);
    const wide = widthIn(c, cs, area, room, AUTO, mem.readI32(q, GI_JUSTIFY) === A_STRETCH && ml !== AUTO && mr !== AUTO);
    mem.writeI32(q, GI_WIDTH, wide);
    mem.writeI32(q, GI_ML, ml); mem.writeI32(q, GI_MR, mr); mem.writeI32(q, GI_MT, mt); mem.writeI32(q, GI_MB, mb);
    const inset = resolve(mem.readI32(cs, S_IT), area) + resolve(mem.readI32(cs, S_IB), area), min = resolveTall(c, cs, mem.readI32(cs, S_MIN_H), AUTO), edges = edgeOf(mt) + edgeOf(mb);
    const tall = gridHeight(c, cs, wide, own, min, AUTO, inset);
    let least = tall + edges, bare = 0;
    if (own <= FIT_CONTENT) {
      if (min > FIT_CONTENT) least = Math.max(inset, min) + edges;
      else if (clipsContents(cs)) least = inset + edges;
      else bare = 1;
    }
    mem.writeI32(q, GI_LEAST, least);
    mem.writeI32(q, GI_SMALL, tall + edges);
    mem.writeI32(q, GI_MOST, tall + edges);
    mem.writeI32(q, GI_FLOOR, inset + edges);
    mem.writeI32(q, GI_BARE, bare);
    if (mem.readI32(q, GI_ALIGN) !== A_BASELINE || mt === AUTO || mb === AUTO) continue;
    // The baseline is known only after the inside is laid out.
    if (tall !== naturalHeight(c, wide)) settle(c, wide, tall);
    const inner = mem.readI32(c, N_BASE), ascent = mt + (inner === AUTO ? tall : inner), line = lines + mem.readI32(q, GI_ROW) * TRACK;
    mem.writeI32(q, GI_ASCENT, ascent);
    if (ascent > mem.readI32(line, TR_ASCENT)) mem.writeI32(line, TR_ASCENT, ascent);
    baselines = true;
  }
  if (baselines) for (let i = 0; i < count; i++) {
    const q = items + i * GRID_ITEM;
    if (mem.readI32(q, GI_ALIGN) !== A_BASELINE || mem.readI32(q, GI_MT) === AUTO || mem.readI32(q, GI_MB) === AUTO) continue;
    const shim = mem.readI32(lines + mem.readI32(q, GI_ROW) * TRACK, TR_ASCENT) - mem.readI32(q, GI_ASCENT);
    mem.writeI32(q, GI_SHIM, shim);
    for (let at = GI_LEAST; at <= GI_FLOOR; at += 4) mem.writeI32(q, at, mem.readI32(q, at) + shim);
  }
  sizeTracks(lines, rows, items, count, GI_ROW, height, rowGap, content === A_STRETCH);
  let tall = height;
  if (height === AUTO) {
    tall = tracksSize(lines, rows, rowGap);
    // Percentages of the height are of what the contents came to.
    if (percentRows(s, along)) {
      mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | B_PERCENT);
      rowGap = edgeOf(resolve(mem.readI32(s, S_ROW_GAP), tall));
      openTracks(lines, rows, along, above, rowTimes, tall, items, count, GI_ROW);
      sizeTracks(lines, rows, items, count, GI_ROW, tall, rowGap, content === A_STRETCH);
    }
  }
  const freeY = tall - tracksSize(lines, rows, rowGap), liveY = liveTracks(lines, 0, rows);
  placeTracks(lines, rows, spaceStart(content, freeY, liveY), rowGap + spaceBetween(content, freeY, liveY));

  let first = -1, last = -1, percent = 0;
  for (let i = 0; i < count; i++) {
    const q = items + i * GRID_ITEM, c = nodeTable + mem.readI32(q, GI_NODE), cs = styleOf(c), column = mem.readI32(q, GI_COLUMN), row = mem.readI32(q, GI_ROW), wide = mem.readI32(q, GI_WIDTH);
    const areaW = areaSize(tracks, column, mem.readI32(q, GI_COLUMNS)), areaH = areaSize(lines, row, mem.readI32(q, GI_ROWS)), ml = mem.readI32(q, GI_ML), mr = mem.readI32(q, GI_MR), mt = mem.readI32(q, GI_MT), mb = mem.readI32(q, GI_MB);
    const own = resolveTall(c, cs, mem.readI32(cs, S_H), areaH), min = resolveTall(c, cs, mem.readI32(cs, S_MIN_H), areaH), room = Math.max(0, areaH - edgeOf(mt) - edgeOf(mb)), align = mem.readI32(q, GI_ALIGN);
    const inset = resolve(mem.readI32(cs, S_IT), areaW) + resolve(mem.readI32(cs, S_IB), areaW), fills = own === AUTO && align === A_STRETCH && mt !== AUTO && mb !== AUTO && !(mem.readF32(cs, S_RATIO) > 0);
    const high = gridHeight(c, cs, wide, fills ? room : own, min, areaH, inset);
    if (percentHeight(cs)) percent = B_PERCENT;
    // A height that is only the natural one stays natural, so nothing has to be laid out again.
    settle(c, wide, own === AUTO && !needsHeight(c) && high === naturalHeight(c, wide) ? AUTO : high);
    const restX = areaW - edgeOf(ml) - edgeOf(mr) - wide, restY = room - high;
    const x = ml === AUTO || mr === AUTO ? autoShift(ml, mr, restX) : edgeShift(mem.readI32(q, GI_JUSTIFY), restX), y = mt === AUTO || mb === AUTO ? autoShift(mt, mb, restY) : align === A_BASELINE ? mem.readI32(q, GI_SHIM) : edgeShift(align, areaH - mt - mb - high);
    place(c, cs, left + mem.readI32(tracks, column * TRACK + TR_AT) + edgeOf(ml) + x, top + mem.readI32(lines, row * TRACK + TR_AT) + edgeOf(mt) + y, areaW, areaH);
    if (first < 0 || comesBefore(q, items + first * GRID_ITEM, false)) first = i;
    if (last < 0 || comesBefore(q, items + last * GRID_ITEM, true)) last = i;
  }
  if (percent !== 0) mem.writeI32(n, N_BITS, mem.readI32(n, N_BITS) | percent);
  mem.writeI32(n, N_BASE, first < 0 ? AUTO : baselineOf(items + first * GRID_ITEM));
  mem.writeI32(n, N_LAST, last < 0 ? AUTO : baselineOf(items + last * GRID_ITEM));
  scratchReset(mark);
  return top + bottom + tall;
}
// The height of an item as wide as WIDE. OWN: what its style says or the room it fills, or a word for the natural one.
function gridHeight(c: number, cs: number, wide: number, own: number, min: number, area: number, inset: number): number {
  let v = own;
  if (v <= FIT_CONTENT) {
    if (mem.readF32(cs, S_RATIO) > 0) {
      v = ratioHeight(c, cs, wide);
      if (min === AUTO && !clipsContents(cs)) v = Math.max(v, naturalHeight(c, wide));
    } else v = naturalHeight(c, wide);
  }
  v = clampSize(v, min, resolveTall(c, cs, mem.readI32(cs, S_MAX_H), area));
  return v < inset ? inset : v;
}
function percentRows(s: number, axis: number): boolean {
  if ((mem.readI32(s, S_ROW_GAP) & 1) !== 0) return true;
  const first = gridTable + mem.readI32(axis, GRID_FIRST), count = mem.readI32(axis, GRID_COUNT) + mem.readI32(axis, GRID_REPEAT) + mem.readI32(axis, GRID_AUTO);
  for (let i = 0; i < count; i++) if (((mem.readI32(first, i * GRID_TRACK + GT_MIN) | mem.readI32(first, i * GRID_TRACK + GT_MAX)) & 1) !== 0) return true;
  return false;
}
function autoShift(before: number, after: number, rest: number): number { return before !== AUTO || rest <= 0 ? 0 : after === AUTO ? rest >> 1 : rest; }
function edgeShift(how: number, rest: number): number { return how === A_CENTER ? rest >> 1 : how === A_END ? rest : 0; }
// Whose baseline is that of the grid: in the first row (or the last one), of an item aligned to it or else of the first one across.
function comesBefore(a: number, b: number, last: boolean): boolean {
  const ra = mem.readI32(a, GI_ROW) + (last ? mem.readI32(a, GI_ROWS) : 0), rb = mem.readI32(b, GI_ROW) + (last ? mem.readI32(b, GI_ROWS) : 0);
  if (ra !== rb) return last ? ra > rb : ra < rb;
  const aligned = mem.readI32(a, GI_ALIGN) === A_BASELINE;
  if (aligned !== (mem.readI32(b, GI_ALIGN) === A_BASELINE)) return aligned;
  return mem.readI32(a, GI_COLUMN) < mem.readI32(b, GI_COLUMN);
}
function baselineOf(q: number): number {
  const c = nodeTable + mem.readI32(q, GI_NODE), inner = mem.readI32(c, N_BASE);
  return mem.readI32(c, N_Y) + (inner === AUTO ? mem.readI32(c, N_H) : inner);
}
