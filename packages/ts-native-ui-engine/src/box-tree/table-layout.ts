// The layout of a table: how wide its columns are, and its rows with the cells in them. Only an app with a table has this file (`setTables`).
// A cell is as wide as its column and as tall as its row; what the row gives it only moves its contents down, so they are laid out once.
import { mem } from "native:mem";
import { TABLE_STYLES, TAG_STYLES } from "@meedwire/ts-native-ui-css";
import { FRAGMENT, G_BASE, G_NEXT, G_Y, fragmentTable, scratch, scratchMark, scratchReset, scratchTake } from "./fragments";
import {
  widthIn, contribution, edgeOf, inlineSizes, layoutRun, naturalHeight, place, placeStatic, prepare, runBaseFirst, runEmpty, runEnd, setTables, settle, settleStyled, shiftFragments,
  resolveTall, sizes, textLines, usedWidth, widestLine, type TableLayout,
} from "./layout";
import { setParts } from "./styles";
import { belowOf, forgetCell, forgetGrid, gridOf, outerOf, paintBorders, placeColumn, placeRows, shareBorders, strip, wear } from "./table-borders";
import { Parts } from "./table-styles";
import { after, cellEnd, firstPart, hasRows, isColumn, isGroup, isText, partOf, rowEnd, sectionEnd, solid, togetherUntil } from "./table-walk";
import { reaches } from "./update";
import {
  AUTO, A_RAISE, CAPTION_BELOW, COLLAPSED, FIXED_COLUMNS, B_FORCED, B_FREE, B_LEARNED, B_PERCENT, B_SIZES, B_STALE, B_USED, FIT_CONTENT, F_ABSOLUTE, F_FIXED, F_INLINE, F_NONE, F_RATIO_BORDER, F_RELATIVE, MARGIN, N_BASE, N_BITS, N_CONTAINER, N_EXTRA,
  N_H, N_LAST, N_MAX, N_MIN, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, PART_CAPTION, PART_CELL, PART_COLUMN, PART_COLUMNS, PART_FOOT, PART_HEAD, PART_BITS, PART_ROW, PART_TABLE, R_BOTTOM, R_MIDDLE, R_TOP, S_BOTTOM, S_COLUMN_GAP, S_FLAGS,
  S_H, S_IB, S_IL, S_IR, S_IT, S_LEFT, S_MAX_W, S_MB, S_MIN_H, S_MIN_W, S_ML, S_MR, S_MT, S_PART, S_RIGHT, S_ROW_GAP, S_TOP, S_W, field, marginTable, newMargins, resolve, resolveFixed,
  styleOf, whole, wordPercent,
} from "./tables";

// A column, in the scratch: what its cells ask of it, as a width in px (FIXED) or a share of the table (SHARED, a percentage), and what it got. BUSY:
// how many of the next rows have a cell of a row above in it. OWN: some cell starts in it, or a <col> gave it a width; the others are nothing but
// what a cell goes over, without a space of their own.
const OUTER = 28, COLUMN = 32, CO_MIN = 0, CO_MAX = 4, CO_KIND = 8, CO_SHARE = 12, CO_WIDTH = 16, CO_X = 20, CO_BUSY = 24, CO_OWN = 28;
const FREE = 0, FIXED = 1, SHARED = 2;
// As wide as there is room.
const WIDEST = 1 << 26;
let columns = 0, count = 0;
// How many of them have a space beside, and whether some cell goes over more than one row.
let owned = 0, tallCells = false;
function openColumn(i: number): number {
  while (count <= i) { mem.fill(scratchTake(COLUMN), 0, COLUMN); count += 1; }
  return columns + i * COLUMN;
}
// The first column from `i` on that no cell of a row above is in.
function freeColumn(i: number): number {
  let at = i;
  while (at < count && mem.readI32(columns + at * COLUMN, CO_BUSY) > 0) at += 1;
  return at;
}
function keepBusy(i: number, wide: number, rows: number): void { for (let at = i; at < i + wide && at < count; at++) mem.writeI32(columns + at * COLUMN, CO_BUSY, rows); }
// The next row, or the first one of a group.
function leaveRow(all: boolean): void { for (let at = columns; at < columns + count * COLUMN; at += COLUMN) { const busy = mem.readI32(at, CO_BUSY); if (busy > 0) mem.writeI32(at, CO_BUSY, all ? 0 : busy - 1); } }

// The widths.
function askColumn(i: number, least: number, most: number, kind: number, share: number): void {
  const c = openColumn(i);
  mem.writeI32(c, CO_OWN, 1);
  const was = mem.readI32(c, CO_KIND), max = mem.readI32(c, CO_MAX), min = Math.max(mem.readI32(c, CO_MIN), least);
  mem.writeI32(c, CO_MIN, min);
  // A width in px goes before what the contents of other cells would like.
  mem.writeI32(c, CO_MAX, Math.max(min, was === FIXED && kind === FREE ? max : was === FREE && kind === FIXED ? most : Math.max(max, most)));
  if (kind > was) mem.writeI32(c, CO_KIND, kind);
  if (share > mem.readF32(c, CO_SHARE)) mem.writeF32(c, CO_SHARE, share);
}
// `table-layout: fixed`: only the first row says how wide a column is, and never its contents.
let fixed = false;
// The cells that go over WIDE columns ask for them after those that go over fewer. MORE: how many the next ones do.
let wide = 1, more = 0;
function askCell(c: number, i: number, first: boolean): number {
  const own = wear(c, false), next = askWorn(c, i, first);
  strip(c, own);
  return next;
}
function askWorn(c: number, i: number, first: boolean): number {
  const s = styleOf(c), across = mem.readI32(s, S_COLUMN_GAP), rows = mem.readI32(s, S_ROW_GAP);
  if (rows > 1) { tallCells = true; keepBusy(i, across, rows); }
  if (across !== wide) {
    if (across > wide) {
      more = more === 0 ? across : Math.min(more, across);
      if (wide === 1) { openColumn(i + across - 1); mem.writeI32(openColumn(i), CO_OWN, 1); if (rows > 1) keepBusy(i, across, rows); }
    }
    return i + across;
  }
  const word = mem.readI32(s, S_W), share = wordPercent(word), said = share > 0 ? AUTO : resolve(word, AUTO);
  if (fixed) {
    if (!first) askColumn(i, 0, 0, FREE, 0);
    else if (across > 1) shareFixed(i, across, said > FIT_CONTENT ? said : 0, share);
    else if (count > i && mem.readI32(columns + i * COLUMN, CO_KIND) !== FREE) mem.writeI32(columns + i * COLUMN, CO_OWN, 1);
    else askColumn(i, said > FIT_CONTENT ? said : 0, said > FIT_CONTENT ? said : 0, share > 0 ? SHARED : said > FIT_CONTENT ? FIXED : FREE, share);
    if (rows > 1) keepBusy(i, across, rows);
    return i + across;
  }
  sizes(c);
  const low = usedWidth(c, mem.readI32(s, S_MIN_W), AUTO, 0), high = usedWidth(c, mem.readI32(s, S_MAX_W), AUTO, 0), least = Math.max(mem.readI32(c, N_MIN), low);
  let most = Math.max(least, said > FIT_CONTENT ? said : mem.readI32(c, N_MAX));
  if (high >= 0 && high < most) most = Math.max(least, high);
  if (across > 1) { shareSpan(i, across, least, most, share); return i + across; }
  askColumn(i, least, most, share > 0 ? SHARED : said > FIT_CONTENT ? FIXED : FREE, share);
  if (rows > 1) keepBusy(i, 1, rows);
  return i + 1;
}
function spaceInside(from: number, stop: number): number {
  let inside = -1;
  for (let at = from; at < stop; at += COLUMN) inside += mem.readI32(at, CO_OWN);
  return Math.max(0, inside) * space;
}
// What a cell over many columns asks beyond what they have goes to them as the width of a table would.
let space = 0;
function shareSpan(i: number, across: number, least: number, most: number, share: number): void {
  const from = columns + i * COLUMN, stop = from + across * COLUMN, inside = spaceInside(from, stop);
  if (share > 0) {
    let rest = share, loose = 0, free = 0;
    for (let at = from; at < stop; at += COLUMN) {
      if (mem.readI32(at, CO_KIND) === SHARED) rest -= mem.readF32(at, CO_SHARE);
      else if (mem.readI32(at, CO_OWN) !== 0) { loose += mem.readI32(at, CO_MAX); free += 1; }
    }
    if (rest > 0) for (let at = from; at < stop; at += COLUMN) {
      if (mem.readI32(at, CO_KIND) === SHARED || mem.readI32(at, CO_OWN) === 0) continue;
      mem.writeF32(at, CO_SHARE, loose === 0 ? rest / free : rest * mem.readI32(at, CO_MAX) / loose);
      mem.writeI32(at, CO_KIND, SHARED);
    }
  }
  if (least > inside) { shareWidth(from, stop, least - inside); for (let at = from; at < stop; at += COLUMN) mem.writeI32(at, CO_MIN, Math.max(mem.readI32(at, CO_MIN), mem.readI32(at, CO_WIDTH))); }
  for (let at = from; at < stop; at += COLUMN) mem.writeI32(at, CO_MAX, Math.max(mem.readI32(at, CO_MIN), mem.readI32(at, CO_MAX)));
  if (most > inside) { shareWidth(from, stop, most - inside); for (let at = from; at < stop; at += COLUMN) mem.writeI32(at, CO_MAX, Math.max(mem.readI32(at, CO_MAX), mem.readI32(at, CO_WIDTH))); }
}
// The same in a table that does not ask its contents: a part for each one that has no width.
function shareFixed(i: number, across: number, said: number, share: number): void {
  const part = Math.floor(Math.max(0, said - (across - 1) * space) / across);
  for (let k = 0; k < across; k++) if (mem.readI32(columns + (i + k) * COLUMN, CO_KIND) === FREE) askColumn(i + k, part, part, share > 0 ? SHARED : said > 0 ? FIXED : FREE, share / across);
}
// What is not a cell, in one of its own.
function askPile(n: number, from: number, stop: number, i: number): void {
  const s = styleOf(n);
  let least = 0, most = 0, c = solid(from, stop);
  while (c < stop) {
    const cs = styleOf(c);
    if ((mem.readI32(cs, S_FLAGS) & F_INLINE) !== 0) {
      inlineSizes(n, s, c, stop, true);
      least = Math.max(least, widestLine);
      const next = inlineSizes(n, s, c, stop, false);
      most = Math.max(most, widestLine);
      c = solid(next, stop);
      continue;
    }
    const edges = edgeOf(resolveFixed(mem.readI32(cs, S_ML))) + edgeOf(resolveFixed(mem.readI32(cs, S_MR)));
    least = Math.max(least, contribution(c, cs, true) + edges);
    most = Math.max(most, contribution(c, cs, false) + edges);
    c = solid(after(c), stop);
  }
  askColumn(i, least, most, FREE, 0);
}
function askText(n: number): void { sizes(n); askColumn(0, mem.readI32(n, N_MIN), mem.readI32(n, N_MAX), FREE, 0); }
function askRows(n: number, from: number, stop: number, first: boolean): void {
  if (isText(n)) { if (wide === 1) askText(n); return; }
  let r = solid(from, stop), top = first;
  while (r < stop) {
    const end = rowEnd(r, stop), row = partOf(r) === PART_ROW, holder = row ? r : n;
    let c = solid(row ? r + NODE : r, end), i = 0;
    if (row && isText(r) && wide === 1) askText(r);
    while (c < end) {
      const next = cellEnd(c, end);
      if (tallCells) i = freeColumn(i);
      if (partOf(c) === PART_CELL) i = askCell(c, i, top);
      else { if (wide === 1) askPile(holder, c, next, i); i += 1; }
      c = solid(next, end);
    }
    if (tallCells) leaveRow(false);
    top = false;
    r = solid(end, stop);
  }
  if (tallCells) leaveRow(true);
}
// A <col>, or a <colgroup> without any, says what its columns are at least. Returns the column after it.
function askCol(c: number, i: number, group: number): number {
  const s = styleOf(c), span = mem.readI32(s, S_COLUMN_GAP);
  let word = mem.readI32(s, S_W), low = mem.readI32(s, S_MIN_W);
  if (group !== 0 && resolve(word, AUTO) === AUTO) word = mem.readI32(styleOf(group), S_W);
  if (group !== 0 && resolve(low, AUTO) === AUTO) low = mem.readI32(styleOf(group), S_MIN_W);
  const share = wordPercent(word), said = share > 0 ? AUTO : resolve(word, AUTO), least = fixed ? 0 : Math.max(0, resolve(low, AUTO)), most = Math.max(least, said > FIT_CONTENT ? said : 0);
  for (let k = 0; k < span; k++) if (share > 0 || most > 0) askColumn(i + k, fixed ? most : least, most, share > 0 ? SHARED : said > FIT_CONTENT ? FIXED : FREE, share); else openColumn(i + k);
  return i + span;
}
// The columns of a table, from `columns` on in the scratch. A table in a cell has columns of its own, so who asks puts these back.
// The boxes of these, that show a background: across when the columns are known (HIGH is AUTO), and down once the rows are. Returns the column after the last.
function placeCol(c: number, i: number, x: number): number {
  const stop = i + mem.readI32(styleOf(c), S_COLUMN_GAP);
  let left = AUTO, right = 0;
  for (let at = columns + i * COLUMN; at < columns + stop * COLUMN; at += COLUMN) if (mem.readI32(at, CO_OWN) !== 0) {
    if (left === AUTO) left = mem.readI32(at, CO_X);
    right = mem.readI32(at, CO_X) + mem.readI32(at, CO_WIDTH);
  }
  mem.writeI32(c, N_X, left === AUTO ? 0 : x + left);
  mem.writeI32(c, N_W, left === AUTO ? 0 : right - left);
  return stop;
}
function placeCols(n: number, x: number): void {
  for (let c = n + NODE, i = 0; c < after(n); c = after(c)) {
    const part = partOf(c);
    if (part === PART_COLUMN) i = placeCol(c, i, x);
    else if (part === PART_COLUMNS) {
      const from = i;
      let left = 0, right = 0;
      for (let k = c + NODE; k < after(c); k = after(k)) if (partOf(k) === PART_COLUMN) {
        i = placeCol(k, i, x);
        const wide = mem.readI32(k, N_W);
        if (wide === 0) continue;
        if (right === 0) left = mem.readI32(k, N_X);
        right = mem.readI32(k, N_X) + wide;
      }
      if (i === from) { i = placeCol(c, i, x); continue; }
      for (let k = c + NODE; k < after(c); k = after(k)) if (mem.readI32(k, N_W) > 0) mem.writeI32(k, N_X, mem.readI32(k, N_X) - left);
      mem.writeI32(c, N_X, left);
      mem.writeI32(c, N_W, right - left);
    }
  }
}
function stretchCols(n: number, top: number, high: number): void {
  for (let c = n + NODE; c < after(n); c = after(c)) if (isColumn(c)) for (let k = c; k < after(c); k += NODE) {
    const some = mem.readI32(k, N_W) > 0;
    mem.writeI32(k, N_Y, k === c && some ? top : 0);
    mem.writeI32(k, N_H, some ? Math.max(0, high) : 0);
  }
}
function askColumns(n: number, s: number): void {
  const end = after(n);
  columns = scratch + scratchMark();
  count = 0;
  wide = 1;
  tallCells = false;
  fixed = (mem.readI32(s, S_PART) & FIXED_COLUMNS) !== 0;
  space = mem.readI32(s, S_COLUMN_GAP);
  for (let c = n + NODE, i = 0; c < end; c = after(c)) {
    const part = partOf(c);
    if (part === PART_COLUMN) i = askCol(c, i, 0);
    else if (part === PART_COLUMNS) {
      const from = i;
      for (let k = c + NODE; k < after(c); k = after(k)) if (partOf(k) === PART_COLUMN) i = askCol(k, i, c);
      if (i === from) i = askCol(c, i, 0);
    }
  }
  while (wide > 0) {
    let c = solid(n + NODE, end), first = true;
    more = 0;
    while (c < end) {
      const part = partOf(c), next = isGroup(part) || part === PART_CAPTION ? after(c) : togetherUntil(c, end, PART_CAPTION, PART_FOOT);
      if (part !== PART_CAPTION && hasRows(c, next)) { if (isGroup(part)) askRows(c, c + NODE, next, first); else askRows(n, c, next, first); first = false; }
      c = solid(next, end);
    }
    wide = more;
  }
  // All the percentages together are at most the whole table.
  let left = 100;
  owned = 0;
  for (let at = columns; at < columns + count * COLUMN; at += COLUMN) {
    const share = Math.min(mem.readF32(at, CO_SHARE), left);
    mem.writeF32(at, CO_SHARE, share);
    owned += mem.readI32(at, CO_OWN);
    left -= share;
  }
}
// A table in a cell is asked in the middle of the one around it, whose numbers wait in the scratch.
function keepOuter(): number {
  const mark = scratchMark(), at = scratchTake(OUTER);
  mem.writeI32(at, 0, columns);
  mem.writeI32(at, 4, count);
  mem.writeI32(at, 8, owned);
  mem.writeI32(at, 12, wide);
  mem.writeI32(at, 16, more);
  mem.writeI32(at, 20, space);
  mem.writeI32(at, 24, (tallCells ? 1 : 0) | (fixed ? 2 : 0));
  return mark;
}
function backToOuter(mark: number): void {
  const at = scratch + mark, bits = mem.readI32(at, 24);
  columns = mem.readI32(at, 0);
  count = mem.readI32(at, 4);
  owned = mem.readI32(at, 8);
  wide = mem.readI32(at, 12);
  more = mem.readI32(at, 16);
  space = mem.readI32(at, 20);
  tallCells = (bits & 1) !== 0;
  fixed = (bits & 2) !== 0;
  scratchReset(mark);
}
function gapOf(s: number, at: number): number { return owned === 0 ? 0 : mem.readI32(s, at); }

// A text is written in the box around it: one that is in no cell is the only cell there is.
function arrangeText(n: number, s: number, w: number): number {
  const container = mem.readI32(n, N_CONTAINER), table = (mem.readI32(s, S_PART) & PART_BITS) === PART_TABLE, across = table ? mem.readI32(s, S_COLUMN_GAP) : 0, along = table ? mem.readI32(s, S_ROW_GAP) : 0;
  const left = resolve(mem.readI32(s, S_IL), container) + across, top = resolve(mem.readI32(s, S_IT), container) + along;
  return top + textLines(n, s, Math.max(0, w - left - across - resolve(mem.readI32(s, S_IR), container)), left, top) + along + resolve(mem.readI32(s, S_IB), container);
}
function onlyCells(n: number): boolean {
  for (let c = n + NODE, end = after(n); c < end; c = after(c)) if (partOf(c) !== PART_CELL || mem.readI32(styleOf(c), S_ROW_GAP) > 1) return false;
  return true;
}

class Tables implements TableLayout {
  least = 0;
  most = 0;
  // Whether the cell that changed last asks for what it asked before.
  private same = false;
  sizes(n: number, s: number): boolean {
    if ((mem.readI32(s, S_PART) & PART_BITS) <= PART_CAPTION) return false;
    if ((mem.readI32(s, S_PART) & PART_BITS) === PART_TABLE) { if ((mem.readI32(s, S_PART) & COLLAPSED) !== 0) shareBorders(n); else forgetGrid(n); }
    const mark = keepOuter(), grid = gridOf(n), outer = outerOf(grid, 1) + outerOf(grid, 3);
    askColumns(n, s);
    let least = 0, most = 0, loose = 0, shared = 100, room = 0;
    for (let at = columns; at < columns + count * COLUMN; at += COLUMN) {
      const max = mem.readI32(at, CO_MAX), share = mem.readF32(at, CO_SHARE);
      least += mem.readI32(at, CO_MIN);
      most += max;
      if (mem.readI32(at, CO_KIND) !== SHARED) { loose += max; continue; }
      shared -= share;
      if (max > 0) room = Math.max(room, share > 0 ? whole(max * 100 / share) : WIDEST);
    }
    // Wide enough for each share to hold its column, and for what is left of the table to hold the others.
    if (shared < 100 && loose > 0) room = Math.max(room, shared > 0 ? whole(loose * 100 / shared) : WIDEST);
    const gaps = gapOf(s, S_COLUMN_GAP) * (owned + 1) + outer;
    // A caption is as wide as the table, that is not less than the least of it.
    const caption = captionLeast(n) - edgeOf(resolveFixed(mem.readI32(s, S_IL))) - edgeOf(resolveFixed(mem.readI32(s, S_IR)));
    this.least = least + gaps;
    this.most = Math.max(least, Math.min(WIDEST, Math.max(most, room))) + gaps;
    if (caption > this.least) { this.least = caption; this.most = Math.max(this.most, caption); }
    backToOuter(mark);
    return true;
  }
  // The half of its borders that is outside of its cells, for a table whose sizes do not count its borders.
  beyond(n: number, tall: boolean): number {
    const s = styleOf(n);
    if ((mem.readI32(s, S_PART) & (PART_BITS | COLLAPSED)) !== (PART_TABLE | COLLAPSED) || (mem.readI32(s, S_FLAGS) & F_RATIO_BORDER) !== 0) return 0;
    sizes(n);
    const grid = gridOf(n);
    return outerOf(grid, tall ? 0 : 1) + outerOf(grid, tall ? 2 : 3);
  }
  // A cell is laid out by its row, that knows how tall it is. A row ends it there when no column changed and it is as tall as it was. The others are
  // of the table, that has the columns.
  reaches(n: number): boolean {
    const s = styleOf(n), part = mem.readI32(s, S_PART) & PART_BITS, known = this.same, bits = mem.readI32(n, N_BITS), least = mem.readI32(n, N_MIN), most = mem.readI32(n, N_MAX);
    this.same = false;
    if (part === PART_TABLE || (part === PART_ROW && known && onlyCells(n))) return reaches(n);
    mem.writeI32(n, N_BITS, (bits | B_STALE) & ~(B_SIZES | B_USED));
    if (part !== PART_CELL) return true;
    if ((bits & B_SIZES) !== 0) { forgetCell(); const own = wear(n, false); sizes(n); strip(n, own); }
    this.same = (bits & B_SIZES) === 0 || (mem.readI32(n, N_MIN) === least && mem.readI32(n, N_MAX) === most);
    return true;
  }
  dressed(n: number, again: boolean): number {
    if (again) forgetCell();
    const own = wear(n, true), s = styleOf(n);
    strip(n, own);
    return s;
  }
  forget(n: number): void { forgetGrid(n); }
  frames(n: number): boolean { forgetCell(); return gridOf(n) !== 0; }
  paint(n: number, x: number, y: number, space: number): void { paintBorders(n, x, y, space); }
  below(grid: number): number { return belowOf(grid); }
  // The cells that start in a column, where they are from its box, for what paints its background in them.
  x = 0;
  y = 0;
  cellIn(col: number, last: number): number {
    let table = col - mem.readI32(col, N_UP) * NODE, left = mem.readI32(col, N_X), top = mem.readI32(col, N_Y);
    if (partOf(table) === PART_COLUMNS) { left += mem.readI32(table, N_X); top += mem.readI32(table, N_Y); table -= mem.readI32(table, N_UP) * NODE; }
    for (let n = last === 0 ? table + NODE : after(last); n < after(table);) {
      const part = partOf(n);
      if ((mem.readI32(styleOf(n), S_FLAGS) & F_NONE) === 0 && (isGroup(part) || part === PART_ROW)) { n += NODE; continue; }
      if (part === PART_CELL) {
        this.x = -left;
        this.y = -top;
        for (let up = n; up !== table; up -= mem.readI32(up, N_UP) * NODE) { this.x += mem.readI32(up, N_X); this.y += mem.readI32(up, N_Y); }
        if (this.x >= 0 && this.x < mem.readI32(col, N_W)) return n;
      }
      n = after(n);
    }
    return 0;
  }
  around(s: number): number { return (mem.readI32(s, S_PART) & PART_BITS) === PART_TABLE ? 2 * mem.readI32(s, S_COLUMN_GAP) : 0; }
  arrange(n: number, s: number, w: number, h: number): number {
    forgetCell();
    if (mem.readI32(n, N_TEXT) !== 0) return arrangeText(n, s, w);
    const part = mem.readI32(s, S_PART) & PART_BITS, end = after(n);
    if (part === PART_ROW) {
      const tall = arrangeCells(n, s, n + NODE, end, 0, h);
      mem.writeI32(n, N_BASE, rowBase);
      mem.writeI32(n, N_LAST, rowBase);
      return tall;
    }
    if (part !== PART_TABLE) {
      // The rows of a group with a height of its own have all of it.
      const own = resolve(mem.readI32(s, S_H), AUTO), over = stackTall, natural = stackRows(n, s, n + NODE, end, 0, 0, w, h);
      stackTall = over;
      if (h === AUTO && own > natural && natural > 0) stackRows(n, s, n + NODE, end, 0, 0, w, own);
      mem.writeI32(n, N_BASE, rowBase);
      mem.writeI32(n, N_LAST, rowBase);
      return natural > 0 ? Math.max(own, natural) : 0;
    }
    return arrangeTable(n, s, w, h);
  }
}

// Gives the columns `room`: each at least its least, then the shares, the widths in px and the others grow up to what they ask, in this order. What
// is left goes to the columns without a width, or to those in px, or to the shares.
function shareWidth(from: number, end: number, room: number): void {
  let least = 0, shared = 0, px = 0, all = 0, free = 0, wanted = 0, kinds = SHARED;
  for (let at = from; at < end; at += COLUMN) {
    const kind = mem.readI32(at, CO_KIND), min = mem.readI32(at, CO_MIN), max = Math.max(min, mem.readI32(at, CO_MAX)), full = kind === SHARED ? Math.max(min, whole(room * mem.readF32(at, CO_SHARE) / 100)) : min;
    mem.writeI32(at, CO_WIDTH, full);
    least += min;
    shared += full;
    px += kind === FIXED ? max : full;
    all += kind === SHARED ? full : max;
    if (mem.readI32(at, CO_OWN) === 0) continue;
    kinds = Math.min(kinds, kind);
    if (kind === FREE) { free += 1; wanted += max; }
  }
  const step = room <= least ? 0 : room < shared ? 1 : room < px ? 2 : room < all ? 3 : 4;
  let rest = room, weights = 0, last = -1;
  // First where each one starts, with what it weighs in the place of X.
  for (let at = from; at < end; at += COLUMN) {
    const kind = mem.readI32(at, CO_KIND), min = mem.readI32(at, CO_MIN), max = Math.max(min, mem.readI32(at, CO_MAX)), full = mem.readI32(at, CO_WIDTH);
    const start = step <= 1 ? min : step === 2 || kind === SHARED ? full : kind === FIXED || step === 4 ? max : min;
    const weight = step === 0 || mem.readI32(at, CO_OWN) === 0 ? 0 : step === 1 ? full - min : step === 2 ? (kind === FIXED ? max - min : 0) : step === 3 ? (kind === FREE ? max - min : 0)
      : kind !== kinds ? 0 : kind === SHARED ? whole(mem.readF32(at, CO_SHARE) * 1024) : free > 0 && wanted === 0 ? 1 : max;
    mem.writeI32(at, CO_WIDTH, start);
    mem.writeI32(at, CO_X, weight);
    rest -= start;
    weights += weight;
    if (weight > 0) last = at;
  }
  let left = rest;
  for (let at = from; at < end; at += COLUMN) {
    const weight = mem.readI32(at, CO_X), more = at === last ? left : weight === 0 ? 0 : Math.floor(rest * weight / weights);
    left -= more;
    mem.writeI32(at, CO_WIDTH, mem.readI32(at, CO_WIDTH) + more);
  }
}
function placeColumns(gap: number): void {
  let x = 0, some = false;
  for (let at = columns; at < columns + count * COLUMN; at += COLUMN) {
    if (mem.readI32(at, CO_OWN) !== 0) { if (some) x += gap; some = true; }
    mem.writeI32(at, CO_X, x);
    x += mem.readI32(at, CO_WIDTH);
  }
}

// How far a relative box is moved.
function offset(s: number, before: number, after: number, base: number): number {
  if ((mem.readI32(s, S_FLAGS) & F_RELATIVE) === 0) return 0;
  const from = resolve(mem.readI32(s, before), base), to = resolve(mem.readI32(s, after), base);
  return from !== AUTO ? from : to !== AUTO ? -to : 0;
}
// Tells the cells of these rows where their columns are. Returns whether any of them has to be laid out.
function widen(from: number, stop: number, width: number, left: number, base: number): boolean {
  let changed = false, r = solid(from, stop);
  while (r < stop) {
    const end = rowEnd(r, stop), row = partOf(r) === PART_ROW, start = row ? 0 : left;
    let c = solid(row ? r + NODE : r, end), i = 0, moved = false;
    if (row) { prepare(r, styleOf(r), width); moved = (mem.readI32(r, N_BITS) & B_STALE) !== 0; }
    while (c < end) {
      if (tallCells) i = freeColumn(i);
      const next = cellEnd(c, end), at = columns + i * COLUMN, s = styleOf(c), x = start + mem.readI32(at, CO_X), cell = partOf(c) === PART_CELL, across = cell ? mem.readI32(s, S_COLUMN_GAP) : 1;
      const far = at + (across - 1) * COLUMN, wide = mem.readI32(far, CO_X) + mem.readI32(far, CO_WIDTH) - mem.readI32(at, CO_X);
      if (cell) {
        if (mem.readI32(s, S_ROW_GAP) > 1) keepBusy(i, across, mem.readI32(s, S_ROW_GAP));
        const to = x + offset(s, S_LEFT, S_RIGHT, width);
        prepare(c, s, base);
        if (mem.readI32(c, N_W) !== wide) { mem.writeI32(c, N_W, wide); mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_STALE); }
        if (mem.readI32(c, N_X) !== to || (mem.readI32(c, N_BITS) & B_STALE) !== 0) { mem.writeI32(c, N_X, to); moved = true; }
      } else {
        // The first one keeps the place of all.
        mem.writeI32(c, N_X, x);
        mem.writeI32(c, N_CONTAINER, wide);
        moved = true;
      }
      i += across;
      c = solid(next, end);
    }
    if (tallCells) leaveRow(false);
    if (moved) { changed = true; if (row) mem.writeI32(r, N_BITS, mem.readI32(r, N_BITS) | B_STALE); }
    r = solid(end, stop);
  }
  if (tallCells) leaveRow(true);
  return changed;
}

function shiftText(n: number, by: number): void {
  for (let g = mem.readI32(n, N_EXTRA); g !== 0; g = mem.readI32(fragmentTable, g * FRAGMENT + G_NEXT)) {
    const at = fragmentTable + g * FRAGMENT;
    mem.writeI32(at, G_Y, mem.readI32(at, G_Y) + by);
    mem.writeI32(at, G_BASE, mem.readI32(at, G_BASE) + by);
  }
}
function shiftBoxes(from: number, stop: number, by: number): void {
  for (let c = from; c < stop; c = after(c)) {
    const flags = mem.readI32(styleOf(c), S_FLAGS);
    if ((flags & (F_ABSOLUTE | F_FIXED)) !== 0) { const at = mem.readI32(c, N_EXTRA) * MARGIN + 4; if (at > 4) mem.writeI32(marginTable, at, mem.readI32(marginTable, at) + by); continue; }
    mem.writeI32(c, N_Y, mem.readI32(c, N_Y) + by);
    shiftFragments(c, by);
  }
}

// Lays out what is not a cell, one box after the other. Returns the height.
let pileBase = AUTO;
function pile(n: number, from: number, stop: number, width: number, left: number, top: number): number {
  const s = styleOf(n);
  let y = top, margin = 0, base = AUTO, c = from;
  while (c < stop) {
    const cs = styleOf(c), flags = mem.readI32(cs, S_FLAGS);
    if ((flags & (F_NONE | F_ABSOLUTE | F_FIXED)) !== 0) { if ((flags & F_NONE) === 0) placeStatic(c, left, y + margin); c = after(c); continue; }
    if ((flags & F_INLINE) !== 0) {
      const next = runEnd(c, stop);
      if (!runEmpty(c, stop)) {
        y += margin + layoutRun(n, s, c, stop, width, AUTO, left, y + margin);
        margin = 0;
        if (base === AUTO) base = runBaseFirst;
      }
      c = next;
      continue;
    }
    prepare(c, cs, width);
    const ml = edgeOf(resolve(mem.readI32(cs, S_ML), width)), mr = edgeOf(resolve(mem.readI32(cs, S_MR), width));
    y += Math.max(margin, edgeOf(resolve(mem.readI32(cs, S_MT), width)));
    const tall = settleStyled(c, cs, widthIn(c, cs, width, width - ml - mr, AUTO, true), AUTO), inner = mem.readI32(c, N_BASE);
    place(c, cs, left + ml, y, width, AUTO);
    if (base === AUTO && inner !== AUTO) base = y + inner;
    y += tall;
    margin = edgeOf(resolve(mem.readI32(cs, S_MB), width));
    c = after(c);
  }
  pileBase = base === AUTO ? AUTO : base - top;
  return y + margin - top;
}

// What a cell asks of its row: the height of its contents, and at least what its style says.
function cellHeight(c: number, s: number): number {
  // Percentages inside are of a height that the row gives after this.
  if ((mem.readI32(c, N_BITS) & B_PERCENT) !== 0) mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_STALE);
  return Math.max(naturalHeight(c, mem.readI32(c, N_W)), resolveTall(c, s, mem.readI32(s, S_H), AUTO), resolveTall(c, s, mem.readI32(s, S_MIN_H), AUTO));
}
// How far down the contents of a clean cell already are.
function shiftOf(c: number): number { return (mem.readI32(c, N_BITS) & B_FORCED) !== 0 ? mem.readI32(c, N_LAST) : 0; }
// The baseline of the contents, or their bottom when they have none.
function cellBase(c: number, s: number): number {
  const base = mem.readI32(c, N_BASE);
  return base === AUTO ? naturalHeight(c, mem.readI32(c, N_W)) - resolveFixed(mem.readI32(s, S_IB)) : base - shiftOf(c);
}
// The height of the contents after what is inside took a part of the one of the cell.
function contentsHeight(n: number, s: number): number {
  let bottom = 0;
  for (let c = n + NODE, end = after(n); c < end; c = after(c)) if ((mem.readI32(styleOf(c), S_FLAGS) & (F_NONE | F_ABSOLUTE | F_FIXED)) === 0) bottom = Math.max(bottom, mem.readI32(c, N_Y) + mem.readI32(c, N_H));
  return bottom + resolveFixed(mem.readI32(s, S_IB));
}
function followsBaseline(s: number): boolean { const raise = field(s, A_RAISE); return raise !== R_TOP && raise !== R_MIDDLE && raise !== R_BOTTOM; }
let rowBase = AUTO;
// Makes a cell as tall as its row, or as its rows, with its contents where they go in it: UP is the line of the row. Returns where these end without one.
function stretchCell(c: number, s: number, height: number, known: boolean, top: number, h: number, up: number): number {
  const wide = mem.readI32(c, N_W);
  let tall = naturalHeight(c, wide), was = shiftOf(c);
  const base = cellBase(c, s);
  if ((mem.readI32(c, N_BITS) & B_PERCENT) !== 0 && (known || resolve(mem.readI32(s, S_H), AUTO) !== AUTO)) {
    settle(c, wide, height);
    was = 0;
    tall = contentsHeight(c, s);
  }
  const raise = field(s, A_RAISE), shift = raise === R_TOP ? 0 : raise === R_MIDDLE ? Math.max(0, height - tall) >> 1 : raise === R_BOTTOM ? Math.max(0, height - tall) : up - base;
  if (shift !== was) {
    if (mem.readI32(c, N_TEXT) !== 0) shiftText(c, shift - was); else shiftBoxes(c + NODE, after(c), shift - was);
    if (mem.readI32(c, N_BASE) !== AUTO) mem.writeI32(c, N_BASE, mem.readI32(c, N_BASE) + shift - was);
  }
  mem.writeI32(c, N_LAST, shift);
  mem.writeI32(c, N_H, height);
  mem.writeI32(c, N_Y, top + offset(s, S_TOP, S_BOTTOM, h));
  mem.writeI32(c, N_BITS, (mem.readI32(c, N_BITS) | B_FORCED) & ~(B_FREE | B_LEARNED));
  return height - resolveFixed(mem.readI32(s, S_IB));
}
// The cells of a row, from `from` to `stop` in `n`. H: the height the row was given, or AUTO. Returns the one it asks for.
function arrangeCells(n: number, s: number, from: number, stop: number, top: number, h: number): number {
  const row = from === n + NODE && (mem.readI32(s, S_PART) & PART_BITS) === PART_ROW, own = row ? resolve(mem.readI32(s, S_H), AUTO) : AUTO;
  let most = Math.max(own, 0), up = -1, down = 0;
  for (let c = solid(from, stop); c < stop;) {
    const next = cellEnd(c, stop), worn = wear(c, true), cs = styleOf(c);
    let tall = 0, base = 0;
    if (partOf(c) === PART_CELL) {
      const asked = cellHeight(c, cs), over = mem.readI32(cs, S_ROW_GAP) > 1;
      // One over many rows only gives the line the others are on.
      if (over) { if (followsBaseline(cs)) up = Math.max(up, cellBase(c, cs)); strip(c, worn); c = solid(next, stop); continue; }
      most = Math.max(most, asked);
      if (!followsBaseline(cs)) { strip(c, worn); c = solid(next, stop); continue; }
      // On the line of the others it is only as tall as its contents.
      tall = naturalHeight(c, mem.readI32(c, N_W));
      base = cellBase(c, cs);
      strip(c, worn);
    } else {
      const x = mem.readI32(c, N_X), wide = mem.readI32(c, N_CONTAINER);
      tall = pile(n, c, next, wide, x, top);
      // For the second time, below.
      mem.writeI32(c, N_X, x);
      mem.writeI32(c, N_CONTAINER, wide);
      base = pileBase === AUTO ? tall : pileBase;
    }
    up = Math.max(up, base);
    down = Math.max(down, tall - base);
    c = solid(next, stop);
  }
  const natural = Math.max(most, up + down), height = h === AUTO ? natural : h;
  let bottom = 0;
  for (let c = solid(from, stop); c < stop;) {
    const next = cellEnd(c, stop), cs = styleOf(c);
    if (partOf(c) !== PART_CELL) {
      const tall = pile(n, c, next, mem.readI32(c, N_CONTAINER), mem.readI32(c, N_X), top);
      shiftBoxes(c, next, up - (pileBase === AUTO ? tall : pileBase));
      c = solid(next, stop);
      continue;
    }
    if (mem.readI32(cs, S_ROW_GAP) === 1) {
      const worn = wear(c, true);
      bottom = Math.max(bottom, stretchCell(c, styleOf(c), height, h !== AUTO || own !== AUTO, top, h, up));
      strip(c, worn);
    }
    c = solid(next, stop);
  }
  rowBase = up >= 0 ? up : bottom;
  return natural;
}

// A row of a table that is given its height, in the scratch: the height it asks for and the one it gets, how it takes part in what is left (GROWS goes
// first), and whether a cell over many rows starts in it.
const LINE = 24, L_TALL = 0, L_KIND = 4, L_SHARE = 8, L_ASKED = 12, L_STARTS = 16, L_RANK = 20, GROWS = 0, IN_PX = 1, IN_SHARES = 2;
function readRow(at: number, r: number, stop: number, tall: number): void {
  const row = partOf(r) === PART_ROW;
  let word = row ? mem.readI32(styleOf(r), S_H) : 0, share = wordPercent(word), kind = row && resolve(word, AUTO) !== AUTO ? IN_PX : GROWS, starts = 0;
  for (let c = solid(row ? r + NODE : r, stop); c < stop; c = solid(after(c), stop)) {
    if (partOf(c) !== PART_CELL) continue;
    if (mem.readI32(styleOf(c), S_ROW_GAP) > 1) { starts = 1; continue; }
    word = mem.readI32(styleOf(c), S_H);
    share = Math.max(share, wordPercent(word));
    if (resolve(word, AUTO) !== AUTO) kind = IN_PX;
  }
  mem.writeI32(at, L_TALL, tall);
  mem.writeI32(at, L_ASKED, tall);
  mem.writeI32(at, L_STARTS, starts);
  mem.writeI32(at, L_KIND, share > 0 ? IN_SHARES : kind);
  mem.writeF32(at, L_SHARE, share);
}
// What the cells over many rows ask beyond the height of these goes to the rows, first for those over fewer.
function growRows(from: number, stop: number, lines: number, end: number, gap: number): void {
  let over = 1, next = 0;
  while (over > 0) {
    let at = lines;
    next = 0;
    for (let r = solid(from, stop); r < stop; at += LINE) {
      const last = rowEnd(r, stop);
      if (mem.readI32(at, L_STARTS) !== 0) for (let c = solid(partOf(r) === PART_ROW ? r + NODE : r, last); c < last; c = solid(after(c), last)) {
        const s = styleOf(c), rows = partOf(c) === PART_CELL ? mem.readI32(s, S_ROW_GAP) : 1, taken = Math.min(rows, (end - at) / LINE);
        if (rows > 1 && taken === over) {
          const own = wear(c, true), tall = cellHeight(c, styleOf(c));
          strip(c, own);
          growTo(at, at + taken * LINE, tall - (taken - 1) * gap);
        } else if (rows > 1 && taken > over) next = next === 0 ? taken : Math.min(next, taken);
      }
      r = solid(last, stop);
    }
    over = next;
  }
}
// What is missing goes to the rows after the first where another such cell starts, or to those without a height, or to all that have something in
// them, or to the last one.
function growTo(from: number, end: number, tall: number): void {
  let rest = tall, best = 0, weights = 0, last = from;
  for (let at = from; at < end; at += LINE) {
    const has = mem.readI32(at, L_TALL), rank = at !== from && mem.readI32(at, L_STARTS) !== 0 ? 4 : has === 0 ? 1 : mem.readI32(at, L_KIND) === GROWS ? 3 : 2;
    mem.writeI32(at, L_RANK, rank);
    rest -= has;
    if (rank > best) { best = rank; weights = 0; }
    if (rank === best) { weights += has; last = at; }
  }
  if (rest <= 0) return;
  let left = rest;
  for (let at = from; at < end; at += LINE) {
    if (mem.readI32(at, L_RANK) !== best) continue;
    const has = mem.readI32(at, L_TALL), more = at === last ? left : weights === 0 ? 0 : Math.floor(rest * has / weights);
    left -= more;
    mem.writeI32(at, L_TALL, has + more);
  }
}
// Gives these rows `h` in all.
function shareHeight(lines: number, end: number, h: number, gaps: number): void {
  let rest = h - gaps, kinds = IN_SHARES, weights = 0, some = 0, last = lines;
  for (let at = lines; at < end; at += LINE) { rest -= mem.readI32(at, L_TALL); kinds = Math.min(kinds, mem.readI32(at, L_KIND)); }
  for (let at = lines; at < end; at += LINE) {
    if (mem.readI32(at, L_KIND) !== IN_SHARES) continue;
    const tall = mem.readI32(at, L_TALL), more = Math.min(Math.max(0, rest), Math.max(0, whole(h * mem.readF32(at, L_SHARE) / 100) - tall));
    mem.writeI32(at, L_TALL, tall + more);
    rest -= more;
  }
  if (rest <= 0) return;
  for (let at = lines; at < end; at += LINE) if (mem.readI32(at, L_KIND) === kinds) { weights += mem.readI32(at, L_TALL); some += 1; }
  for (let at = lines; at < end; at += LINE) if (mem.readI32(at, L_KIND) === kinds && (weights === 0 || mem.readI32(at, L_TALL) > 0)) last = at;
  let left = rest;
  for (let at = lines; at < end; at += LINE) {
    if (mem.readI32(at, L_KIND) !== kinds) continue;
    const tall = mem.readI32(at, L_TALL), more = at === last ? left : Math.floor(weights === 0 ? rest / some : rest * tall / weights);
    mem.writeI32(at, L_TALL, tall + more);
    left -= more;
  }
}
// The rows from `from` to `stop` in `n`, one under the other. H: the height they were given together, or AUTO. Returns the one they ask for.
let stackTall = false;
function stackRows(n: number, s: number, from: number, stop: number, left: number, top: number, width: number, h: number): number {
  const mark = scratchMark(), lines = scratch + mark, gap = mem.readI32(s, S_ROW_GAP), over = stackTall, planned = over || h !== AUTO;
  let asked = 0, base = AUTO, y = top, at = lines;
  if (planned) {
    for (let r = solid(from, stop); r < stop; at += LINE) {
      const end = rowEnd(r, stop), tall = partOf(r) === PART_ROW ? naturalHeight(r, width) : arrangeCells(n, s, r, end, top, AUTO);
      readRow(scratchTake(LINE), r, end, tall);
      r = solid(end, stop);
    }
    if (over) growRows(from, stop, lines, at, gap);
    for (let line = lines; line < at; line += LINE) asked += mem.readI32(line, L_TALL) + gap;
    if (at > lines && h !== AUTO) shareHeight(lines, at, h, ((at - lines) / LINE - 1) * gap);
    at = lines;
  }
  for (let r = solid(from, stop); r < stop; at += LINE) {
    const end = rowEnd(r, stop), given = !planned || (h === AUTO && mem.readI32(at, L_TALL) === mem.readI32(at, L_ASKED)) ? AUTO : mem.readI32(at, L_TALL);
    let tall = 0;
    if (partOf(r) === PART_ROW) {
      const rs = styleOf(r);
      tall = settle(r, width, given);
      place(r, rs, left, y, width, h);
      rowBase = mem.readI32(r, N_BASE);
    } else {
      tall = arrangeCells(n, s, r, end, y, given);
      if (given !== AUTO) tall = given;
    }
    if (over) mem.writeI32(at, L_RANK, rowBase);
    if (base === AUTO) base = y + rowBase;
    y += tall + gap;
    r = solid(end, stop);
  }
  if (over) stretchTall(from, stop, lines, at, top, h, gap);
  scratchReset(mark);
  rowBase = base;
  if (h !== AUTO) return Math.max(0, asked - gap);
  return y === top ? 0 : y - gap - top;
}
// The cells over many rows, once the height of each row is known.
function stretchTall(from: number, stop: number, lines: number, end: number, top: number, h: number, gap: number): void {
  let at = lines, y = top;
  for (let r = solid(from, stop); r < stop; at += LINE) {
    const last = rowEnd(r, stop), row = partOf(r) === PART_ROW;
    if (mem.readI32(at, L_STARTS) !== 0) for (let c = solid(row ? r + NODE : r, last); c < last; c = solid(after(c), last)) {
      const s = styleOf(c), rows = partOf(c) === PART_CELL ? mem.readI32(s, S_ROW_GAP) : 1;
      if (rows === 1) continue;
      let tall = -gap;
      for (let line = at; line < Math.min(end, at + rows * LINE); line += LINE) tall += mem.readI32(line, L_TALL) + gap;
      const own = wear(c, true);
      stretchCell(c, styleOf(c), tall, true, row ? 0 : y, h, mem.readI32(at, L_RANK));
      strip(c, own);
    }
    y += mem.readI32(at, L_TALL) + gap;
    r = solid(last, stop);
  }
}

// The captions, as wide as the table, before its rows or after them.
function captionLeast(n: number): number {
  let least = 0;
  for (let c = n + NODE, end = after(n); c < end; c = after(c)) if (partOf(c) === PART_CAPTION && (mem.readI32(styleOf(c), S_FLAGS) & F_NONE) === 0) {
    const s = styleOf(c);
    least = Math.max(least, contribution(c, s, true) + edgeOf(resolveFixed(mem.readI32(s, S_ML))) + edgeOf(resolveFixed(mem.readI32(s, S_MR))));
  }
  return least;
}
function stackCaptions(n: number, w: number, top: number, below: boolean): number {
  let y = top;
  for (let c = n + NODE, end = after(n); c < end; c = after(c)) {
    const s = styleOf(c), flags = mem.readI32(s, S_FLAGS);
    if (partOf(c) !== PART_CAPTION || (flags & F_NONE) !== 0 || ((mem.readI32(s, S_PART) & CAPTION_BELOW) !== 0) !== below) continue;
    prepare(c, s, w);
    const left = edgeOf(resolve(mem.readI32(s, S_ML), w)), right = edgeOf(resolve(mem.readI32(s, S_MR), w));
    y += edgeOf(resolve(mem.readI32(s, S_MT), w));
    const tall = settleStyled(c, s, widthIn(c, s, w, w - left - right, AUTO, true), AUTO);
    place(c, s, left, y, w, AUTO);
    y += tall + edgeOf(resolve(mem.readI32(s, S_MB), w));
  }
  return y - top;
}

function sectionHeight(n: number, s: number, c: number, next: number, x: number, y: number, inner: number, over: boolean): number {
  stackTall = over;
  return isGroup(partOf(c)) ? naturalHeight(c, inner) : stackRows(n, s, c, next, x, y, inner, AUTO);
}
function arrangeTable(n: number, s: number, w: number, h: number): number {
  // Who has which border is said with the widths.
  sizes(n);
  forgetCell();
  const container = mem.readI32(n, N_CONTAINER), above = stackCaptions(n, w, 0, false), grid = gridOf(n), top = above + resolve(mem.readI32(s, S_IT), container) + outerOf(grid, 0), left = resolve(mem.readI32(s, S_IL), container) + outerOf(grid, 3), bottom = resolve(mem.readI32(s, S_IB), container) + outerOf(grid, 2);
  const width = Math.max(0, w - left - resolve(mem.readI32(s, S_IR), container) - outerOf(grid, 1)), mark = keepOuter(), end = after(n);
  askColumns(n, s);
  const tallHere = tallCells;
  const across = gapOf(s, S_COLUMN_GAP), along = gapOf(s, S_ROW_GAP), inner = Math.max(0, width - 2 * across), x = left + across;
  shareWidth(columns, columns + count * COLUMN, Math.max(0, width - across * (owned + 1)));
  placeColumns(across);
  placeCols(n, x);
  if (grid !== 0) for (let i = 0; i <= count; i++) placeColumn(grid, i, i < count ? x + mem.readI32(columns + i * COLUMN, CO_X) : x + inner);
  for (let c = solid(n + NODE, end); c < end;) {
    const part = partOf(c), next = sectionEnd(c, end);
    if (isGroup(part)) {
      prepare(c, styleOf(c), inner);
      if (widen(c + NODE, next, inner, 0, width)) mem.writeI32(c, N_BITS, mem.readI32(c, N_BITS) | B_STALE);
    } else if (part !== PART_CAPTION) widen(c, next, inner, x, width);
    c = solid(next, end);
  }
  backToOuter(mark);

  // What there is to share, when the table is taller than its rows: for the bodies, or for all when there is none.
  const head = firstPart(n, PART_HEAD), foot = firstPart(n, PART_FOOT);
  let rest = 0, bodies = 0, all = 0, last = 0, lastBody = 0;
  // The captions are not of the height that the table has or was given.
  if (h === AUTO) h = resolveTall(n, s, mem.readI32(s, S_MIN_H), AUTO); else h -= above + stackCaptions(n, w, 0, true);
  if (h !== AUTO) h += above;
  if (h !== AUTO) {
    rest = h - top - bottom - along;
    for (let c = solid(n + NODE, end); c < end;) {
      const next = sectionEnd(c, end);
      if (partOf(c) !== PART_CAPTION && hasRows(c, next)) {
        const tall = sectionHeight(n, s, c, next, x, top, inner, tallHere);
        rest -= tall + along;
        all += tall;
        last = c;
        if (c !== head && c !== foot) { bodies += tall; lastBody = c; }
      }
      c = solid(next, end);
    }
    if (rest < 0) rest = 0;
  }
  let y = top + along, base = AUTO, some = false, spare = rest;
  for (let pass = 0; pass < 3; pass++) for (let c = solid(n + NODE, end); c < end;) {
    const next = sectionEnd(c, end), here = c, part = partOf(c), group = isGroup(part);
    c = solid(next, end);
    if (part === PART_CAPTION || pass !== (here === head ? 0 : here === foot ? 2 : 1)) continue;
    const rows = hasRows(here, next), cs = styleOf(here);
    let given = AUTO, tall = 0;
    if (h !== AUTO && rows) {
      const natural = sectionHeight(n, s, here, next, x, y, inner, tallHere), grows = lastBody === 0 || (here !== head && here !== foot), weight = lastBody === 0 ? all : bodies;
      const more = here === (lastBody === 0 ? last : lastBody) ? spare : grows && weight > 0 ? Math.floor(rest * natural / weight) : 0;
      if (grows) spare -= more;
      given = natural + (grows ? more : 0);
    }
    stackTall = tallHere;
    if (group) {
      tall = settle(here, inner, given);
      place(here, cs, x, y, width, h);
      rowBase = mem.readI32(here, N_BASE);
    } else {
      tall = stackRows(n, s, here, next, x, y, inner, given);
      if (given !== AUTO) tall = given;
    }
    if (!rows) continue;
    if (base === AUTO && rowBase !== AUTO) base = group ? y + rowBase : rowBase;
    y += tall + along;
    some = true;
  }
  stretchCols(n, top + along, y - along - top - along);
  mem.writeI32(n, N_BASE, base);
  mem.writeI32(n, N_LAST, base);
  const tall = h === AUTO ? (some ? y : top) + bottom : Math.max((some ? y : top) + bottom, h), below = stackCaptions(n, w, tall, true);
  // Its background and its edges are only of the rows.
  let extra = mem.readI32(n, N_EXTRA);
  if (extra === 0 && above + below > 0) { extra = newMargins(); mem.writeI32(n, N_EXTRA, extra); }
  if (extra !== 0) { mem.writeI32(marginTable, extra * MARGIN + 8, above); if (grid === 0) mem.writeI32(marginTable, extra * MARGIN + 12, below); }
  if (grid !== 0) placeRows(n, below);
  return tall + below;
}

export function useTables(): void {
  setTables(new Tables());
  setParts(new Parts());
  if (!TAG_STYLES.includes(TABLE_STYLES[0]!)) for (const said of TABLE_STYLES) TAG_STYLES.push(said);
}
