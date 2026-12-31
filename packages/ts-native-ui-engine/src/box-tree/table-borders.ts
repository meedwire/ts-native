// The borders of a table whose cells share them (`border-collapse: collapse`): which one wins on each edge of the grid, what a cell has of them, and
// how they are painted. A cell keeps the borders it says apart from its box (`borderWords`), that has half of the ones that won.
import { mem } from "native:mem";
import { scratch, scratchMark, scratchReset, scratchTake } from "./fragments";
import { reserveRegion } from "./memory";
import { reliefOf } from "./looks";
import { Q_BOX, Q_FILL, Q_RECT, SPACE, S_MATRIX, borderEdge, edge, newQuad, paintDashes, spaceBounds, spaceTable } from "./paint";
import { AUTO_WORD } from "./styles";
import { after, cellEnd, firstPart, hasRows, isColumn, isGroup, isText, partOf, rowEnd, sectionEnd, solid } from "./table-walk";
import {
  B_LEARNED, B_SIZES, B_STALE, B_USED, COLLAPSED, FIT_CONTENT, F_RATIO_BORDER, LAST_STYLE, MARGIN, N_BITS, N_CONTAINER, N_EXTRA, N_H, N_STYLE, N_TEXT, N_UP, N_Y, NODE, PART_BITS, PART_CAPTION, PART_CELL,
  PART_COLUMN, PART_COLUMNS, PART_FOOT, PART_HEAD, PART_ROW, PART_TABLE, PX, STYLE, S_BT, S_COLUMN_GAP, S_FLAGS, S_H, S_IT, S_MAX_H, S_MAX_W, S_MIN_H, S_MIN_W, S_PART, S_ROW_GAP, S_W, gridTable, lengthWord, marginTable,
  newMargins, resolve, styleOf, styleTable,
} from "./tables";

// A border: its color and its LINE, that says which one wins as a number: a hidden one, then the widest, then the style. INNER: a cell goes over that
// edge. COVERED: a cell of a row above goes over the slot. FROM: what gave the border (OF_CELL...), and SECOND when it is the one after the edge, to
// the right or below. Between cells an outset one is a groove and an inset one a ridge, also to win, as in Chrome.
const HIDDEN = 1 << 12, WINS = 8191, INNER = 1 << 13, COVERED = 1 << 14, FROM = 15, SECOND = 1 << 18;
const OF_CELL = 0, OF_ROW = 1, OF_GROUP = 2, OF_COLUMN = 3, OF_COLUMNS = 4, OF_TABLE = 5;
const LINES = ["groove", "ridge", "dotted", "dashed", "solid", "double"], RIDGE = 2, DOTTED = 3, DASHED = 4, SOLID = 5, DOUBLE = 6;
export function lineOf(style: string, width: number): number {
  if (style === "hidden") return HIDDEN;
  return width === 0 ? 0 : (Math.min(255, width) << 4) | (LINES.indexOf(style === "outset" ? "groove" : style === "inset" ? "ridge" : style) + 1);
}
function widthOf(edge: number): number { return (mem.readI32(edge, 4) >> 4) & 255; }
const SAME = (255 << 4) | INNER | COVERED;

// What a table has: its size, how many rows and columns, the captions after the rows, the outer borders in px from the top, the widest one and the
// number of this grid. Then a slot for each cell with its left and its top edge, with one more row and one more column for the last ones, where the
// columns and the rows start, and the PARTS it comes from. It comes from the margins of the node, that have there its number under 0.
const HEAD = 48, H_KIND = 0, H_ROWS = 4, H_COLUMNS = 8, H_BELOW = 12, H_OUTER = 16, H_WIDEST = 32, H_SERIAL = 36, H_PARTS = 40, SLOT = 16, EDGE = 8, UNIT = 256;
const grids = reserveRegion(1 << 28), spareGrids: number[] = [];
let gridsTop = 1, serial = 0;
function numberOfGrid(n: number): number {
  if ((mem.readI32(styleOf(n), S_PART) & PART_BITS) !== PART_TABLE || mem.readI32(n, N_TEXT) !== 0) return 0;
  const extra = mem.readI32(n, N_EXTRA); return extra === 0 ? 0 : Math.max(0, -mem.readI32(marginTable, extra * MARGIN + 12));
}
export function gridOf(n: number): number { const number = numberOfGrid(n); return number === 0 ? 0 : grids + number * UNIT; }
// One with room for this many bytes: each kind is twice as large as the one before, and what is not written costs nothing.
function takeGrid(bytes: number): number {
  let kind = 0;
  while ((UNIT << kind) < bytes) kind += 1;
  while (spareGrids.length <= kind) spareGrids.push(0);
  let number = spareGrids[kind]!;
  if (number !== 0) spareGrids[kind] = mem.readI32(grids + number * UNIT, H_ROWS); else { number = gridsTop; gridsTop += 1 << kind; }
  mem.writeI32(grids + number * UNIT, H_KIND, kind);
  return number;
}
export function forgetGrid(n: number): void {
  const number = numberOfGrid(n);
  if (number === 0) return;
  forgetCell();
  const at = grids + number * UNIT, kind = mem.readI32(at, H_KIND);
  mem.writeI32(marginTable, mem.readI32(n, N_EXTRA) * MARGIN + 12, mem.readI32(at, H_BELOW));
  mem.writeI32(at, H_ROWS, spareGrids[kind]!);
  spareGrids[kind] = number;
}
export function belowOf(number: number): number { return mem.readI32(grids - number * UNIT, H_BELOW); }
export function outerOf(grid: number, side: number): number { return grid === 0 ? 0 : mem.readI32(grid, H_OUTER + side * 4) * PX >> 1; }
function slotOf(grid: number, columns: number, row: number, column: number): number { return grid + HEAD + (row * (columns + 1) + column) * SLOT; }
function startsOf(grid: number): number { return grid + HEAD + (mem.readI32(grid, H_ROWS) + 1) * (mem.readI32(grid, H_COLUMNS) + 1) * SLOT; }

// The rows from the top to the bottom, in the scratch: the first box and the end of the row, the group it is in, the row after the last one of it, and
// whether some border of it changed.
const ROW = 20, R_FROM = 0, R_STOP = 4, R_GROUP = 8, R_LAST = 12, R_CHANGED = 16;
function readRows(n: number): number {
  const head = firstPart(n, PART_HEAD), foot = firstPart(n, PART_FOOT), end = after(n);
  let rows = 0;
  for (let pass = 0; pass < 3; pass++) for (let c = solid(n + NODE, end); c < end;) {
    const next = sectionEnd(c, end), here = c, part = partOf(c), first = rows;
    c = solid(next, end);
    if (part === PART_CAPTION || pass !== (here === head ? 0 : here === foot ? 2 : 1) || !hasRows(here, next) || isText(here)) continue;
    for (let r = solid(isGroup(part) ? here + NODE : here, next); r < next; rows += 1) {
      const at = scratchTake(ROW), stop = rowEnd(r, next);
      mem.writeI32(at, R_FROM, (r - n) / NODE);
      mem.writeI32(at, R_STOP, (stop - n) / NODE);
      mem.writeI32(at, R_GROUP, isGroup(part) ? (here - n) / NODE : 0);
      mem.writeI32(at, R_CHANGED, 0);
      r = solid(stop, next);
    }
    for (let at = scratch + scratchMark() - ROW, i = rows; i > first; i--, at -= ROW) mem.writeI32(at, R_LAST, rows);
  }
  return rows;
}
function firstCell(n: number, row: number): number { const r = n + mem.readI32(row, R_FROM) * NODE; return partOf(r) !== PART_ROW ? r : isText(r) ? n + mem.readI32(row, R_STOP) * NODE : r + NODE; }
function wordsOf(n: number): number { return (mem.readI32(styleOf(n), S_PART) >>> 16) << 4; }

// Gives an edge a border, if it wins over the one that is there. Of two alike the first one stays: they come from the cells to the table, and from the
// left and the top.
function offer(edge: number, words: number, side: number, from: number): void {
  const line = mem.readI32(gridTable + words, 16 + side * 4), was = mem.readI32(edge, 4);
  if ((was & INNER) !== 0 || line <= (was & WINS)) return;
  mem.writeI32(edge, 0, mem.readI32(gridTable + words, side * 4));
  mem.writeI32(edge, 4, line | (was & COVERED) | (from << FROM) | (side === 0 || side === 3 ? SECOND : 0));
}
// The four edges of a box over these rows and columns.
function offerAll(grid: number, columns: number, words: number, from: number, top: number, bottom: number, left: number, right: number): void {
  if (words === 0) return;
  const step = (columns + 1) * SLOT;
  for (let i = left, up = slotOf(grid, columns, top, left) + EDGE, down = slotOf(grid, columns, bottom, left) + EDGE; i < right; i++, up += SLOT, down += SLOT) { offer(up, words, 0, from); offer(down, words, 2, from); }
  for (let k = top, at = slotOf(grid, columns, top, left); k < bottom; k++, at += step) { offer(at, words, 3, from); offer(at + (right - left) * SLOT, words, 1, from); }
}
function offerColumns(n: number, grid: number, rows: number, columns: number, groups: boolean): number {
  let i = 0;
  for (let c = n + NODE; c < after(n); c = after(c)) {
    const part = partOf(c), from = i;
    if (part === PART_COLUMNS) for (let k = c + NODE; k < after(c); k = after(k)) if (partOf(k) === PART_COLUMN) i = offerColumn(k, i, grid, rows, columns, !groups);
    if (part === PART_COLUMN) i = offerColumn(c, i, grid, rows, columns, !groups);
    else if (part === PART_COLUMNS) {
      if (i === from) i += mem.readI32(styleOf(c), S_COLUMN_GAP);
      if (groups && grid !== 0) offerAll(grid, columns, wordsOf(c), OF_COLUMNS, 0, rows, Math.min(columns, from), Math.min(columns, i));
    }
  }
  return i;
}
function offerColumn(c: number, i: number, grid: number, rows: number, columns: number, now: boolean): number {
  const stop = i + mem.readI32(styleOf(c), S_COLUMN_GAP);
  if (now && grid !== 0) for (let k = i; k < Math.min(columns, stop); k++) offerAll(grid, columns, wordsOf(c), OF_COLUMN, 0, rows, k, k + 1);
  return stop;
}

// Says which border wins on each edge of a table, before its cells are asked how large they are. The ones that have another share of them now are laid
// out again.
// What a grid comes from: each part as it is written, with its borders, and how many columns and rows it takes or which row it is. Writes them after the
// grid, or, KNOWN, says whether they are the ones there: a text that changes says nothing about borders. Returns how many; 0 when they are others, or
// when there is a box in the table that nobody wrote a part around.
const PART = 8;
function readParts(n: number, grid: number, known: boolean): number {
  const list = startsOf(grid) + (mem.readI32(grid, H_ROWS) + mem.readI32(grid, H_COLUMNS) + 2) * 4, most = known ? mem.readI32(grid, H_PARTS) : 0;
  let count = 0;
  for (let c = n, end = after(n); c < end;) {
    const s = styleOf(c), part = partOf(c);
    let more = 0;
    if (c !== n) {
      const parent = c - mem.readI32(c, N_UP) * NODE, up = parent === n ? 0 : partOf(parent);
      if (part === PART_CAPTION || (!isColumn(c) && solid(c, after(parent)) !== c)) { c = after(c); continue; }
      if (part === 0 || (part !== PART_CELL && (isText(c) || (part === PART_ROW ? up === PART_ROW : up !== 0 && (part !== PART_COLUMN || up !== PART_COLUMNS))))) return 0;
      more = (up << 26) | mem.readI32(s, S_COLUMN_GAP);
      if (part === PART_CELL) more |= mem.readI32(s, S_ROW_GAP) << 10;
      else if (part === PART_ROW) {
        const row = marginTable + mem.readI32(c, N_EXTRA) * MARGIN;
        if (known && (mem.readI32(c, N_EXTRA) === 0 || mem.readI32(row, 4) !== mem.readI32(grid, H_SERIAL))) return 0;
        more = (up << 26) | mem.readI32(row, 0);
      } else if (isGroup(part)) more = 0;
    }
    if (!known) scratchTake(PART);
    const at = list + count * PART;
    if (!known) { mem.writeI32(at, 0, mem.readI32(s, S_PART)); mem.writeI32(at, 4, more); }
    else if (count === most || mem.readI32(at, 0) !== mem.readI32(s, S_PART) || mem.readI32(at, 4) !== more) return 0;
    count += 1;
    c = part === PART_CELL ? after(c) : c + NODE;
  }
  return known && count !== most ? 0 : count;
}

// How many times the borders of a table were shared, for the tests of cost.
export let bordersShared = 0;
export function shareBorders(n: number): void {
  const old = gridOf(n);
  if (old !== 0 && readParts(n, old, true) !== 0) { forgetCell(); return; }
  const mark = scratchMark(), list = scratch + mark, rows = readRows(n);
  let columns = countColumns(n, list, rows), some = wordsOf(n) !== 0 || old !== 0;
  for (let c = n + NODE; c < after(n) && !some; c += NODE) some = (mem.readI32(styleOf(c), S_FLAGS) < 0 && (mem.readI32(styleOf(c), S_PART) & COLLAPSED) !== 0 && wordsOf(c) !== 0);
  forgetCell();
  if (!some) { scratchReset(mark); return; }
  columns = Math.max(columns, offerColumns(n, 0, rows, columns, false));
  let bytes = HEAD + (rows + 1) * (columns + 1) * SLOT + (rows + columns + 2) * 4;
  const grid = scratchTake(bytes), step = (columns + 1) * SLOT;
  mem.fill(grid, 0, bytes);
  for (let k = 0, row = list; k < rows; k++, row += ROW) {
    const stop = n + mem.readI32(row, R_STOP) * NODE, last = mem.readI32(row, R_LAST);
    for (let c = solid(firstCell(n, row), stop), i = 0; c < stop; c = solid(cellEnd(c, stop), stop)) {
      while (i < columns && (mem.readI32(slotOf(grid, columns, k, i), 4) & COVERED) !== 0) i += 1;
      if (partOf(c) !== PART_CELL) { i += 1; continue; }
      const s = styleOf(c), right = Math.min(columns, i + mem.readI32(s, S_COLUMN_GAP)), bottom = Math.min(last, k + mem.readI32(s, S_ROW_GAP));
      for (let y = k; y < bottom; y++) for (let x = i; x < right; x++) {
        const at = slotOf(grid, columns, y, x);
        mem.writeI32(at, 4, mem.readI32(at, 4) | (y > k ? COVERED : 0) | (x > i ? INNER : 0));
        if (y > k) mem.writeI32(at, EDGE + 4, mem.readI32(at, EDGE + 4) | INNER);
      }
      offerAll(grid, columns, wordsOf(c), OF_CELL, k, bottom, i, right);
      i = right;
    }
  }
  for (let k = 0, row = list; k < rows; k++, row += ROW) { const r = n + mem.readI32(row, R_FROM) * NODE; if (partOf(r) === PART_ROW) offerAll(grid, columns, wordsOf(r), OF_ROW, k, k + 1, 0, columns); }
  for (let k = 0, row = list; k < rows; k++, row += ROW) {
    const group = mem.readI32(row, R_GROUP), last = mem.readI32(row, R_LAST);
    if (group !== 0 && (k === 0 || mem.readI32(row - ROW, R_GROUP) !== group)) offerAll(grid, columns, wordsOf(n + group * NODE), OF_GROUP, k, last, 0, columns);
  }
  offerColumns(n, grid, rows, columns, false);
  offerColumns(n, grid, rows, columns, true);
  offerAll(grid, columns, wordsOf(n), OF_TABLE, 0, rows, 0, columns);
  let widest = 0;
  for (let k = 0; k <= rows; k++) for (let i = 0; i <= columns; i++) {
    const at = slotOf(grid, columns, k, i), left = widthOf(at), top = widthOf(at + EDGE);
    if (k === 0) outer(grid, 0, top);
    if (k === rows) outer(grid, 2, top);
    if (i === 0) outer(grid, 3, left);
    if (i === columns) outer(grid, 1, left);
    widest = Math.max(widest, left, top);
  }
  serial += 1;
  bordersShared += 1;
  mem.writeI32(grid, H_ROWS, rows);
  mem.writeI32(grid, H_COLUMNS, columns);
  mem.writeI32(grid, H_WIDEST, widest);
  mem.writeI32(grid, H_SERIAL, serial);
  // What a row had of them is where it was in the grid before.
  const known = old !== 0 && mem.readI32(old, H_COLUMNS) === columns;
  for (let k = 0, row = list; k < rows; k++, row += ROW) {
    const r = n + mem.readI32(row, R_FROM) * NODE, extra = partOf(r) === PART_ROW && !isText(r) ? mem.readI32(r, N_EXTRA) * MARGIN : 0;
    const was = known && extra !== 0 && mem.readI32(marginTable, extra + 4) === mem.readI32(old, H_SERIAL) ? mem.readI32(marginTable, extra) : -1;
    // The cells of one that got or lost some are in other columns.
    mem.writeI32(row, R_CHANGED, was >= 0 && (mem.readI32(r, N_BITS) & B_STALE) === 0 && sameWidths(slotOf(old, columns, was, 0), slotOf(grid, columns, k, 0), step) ? 0 : 1);
    if (partOf(r) === PART_ROW && !isText(r)) {
      let entry = extra / MARGIN;
      if (entry === 0) { entry = newMargins(); mem.writeI32(r, N_EXTRA, entry); }
      mem.writeI32(marginTable, entry * MARGIN, k);
      mem.writeI32(marginTable, entry * MARGIN + 4, serial);
    }
  }
  for (let k = 0, row = list; k < rows; k++, row += ROW) {
    const stop = n + mem.readI32(row, R_STOP) * NODE;
    for (let c = solid(firstCell(n, row), stop); c < stop; c = solid(cellEnd(c, stop), stop)) {
      if (partOf(c) !== PART_CELL) continue;
      let changed = mem.readI32(row, R_CHANGED) !== 0;
      for (let y = Math.min(mem.readI32(row, R_LAST), k + mem.readI32(styleOf(c), S_ROW_GAP)) - k - 1; y > 0 && !changed; y--) changed = mem.readI32(row + y * ROW, R_CHANGED) !== 0;
      if (changed) mem.writeI32(c, N_BITS, (mem.readI32(c, N_BITS) | B_STALE) & ~(B_SIZES | B_USED | B_LEARNED));
    }
  }
  const parts = readParts(n, grid, false);
  mem.writeI32(grid, H_PARTS, parts);
  bytes += parts * PART;
  const below = old === 0 ? 0 : mem.readI32(old, H_BELOW);
  if (old === 0 || (UNIT << mem.readI32(old, H_KIND)) < bytes) {
    forgetGrid(n);
    let extra = mem.readI32(n, N_EXTRA);
    if (extra === 0) { extra = newMargins(); mem.writeI32(n, N_EXTRA, extra); }
    mem.writeI32(marginTable, extra * MARGIN + 12, -takeGrid(bytes));
  }
  const to = gridOf(n);
  mem.copy(to + H_ROWS, grid + H_ROWS, bytes - H_ROWS);
  mem.writeI32(to, H_BELOW, below);
  scratchReset(mark);
}
function outer(grid: number, side: number, width: number): void { mem.writeI32(grid, H_OUTER + side * 4, Math.max(mem.readI32(grid, H_OUTER + side * 4), width)); }
// The edges around a row, its own and the ones on top of the next.
function sameWidths(a: number, b: number, step: number): boolean {
  for (let i = 0; i < step; i += SLOT) if (((mem.readI32(a, i + 4) ^ mem.readI32(b, i + 4)) & SAME) !== 0 || ((mem.readI32(a, i + EDGE + 4) ^ mem.readI32(b, i + EDGE + 4)) & SAME) !== 0 || widthOf(a + step + i + EDGE) !== widthOf(b + step + i + EDGE)) return false;
  return true;
}
// How many columns the cells take, with how many of the next rows each one is still taken for in the scratch.
function countColumns(n: number, list: number, rows: number): number {
  const mark = scratchMark(), busy = scratch + mark;
  let columns = 0;
  for (let k = 0, row = list; k < rows; k++, row += ROW) {
    const stop = n + mem.readI32(row, R_STOP) * NODE, last = mem.readI32(row, R_LAST);
    for (let c = solid(firstCell(n, row), stop), i = 0; c < stop; c = solid(cellEnd(c, stop), stop)) {
      while (i < columns && mem.readI32(busy, i * 4) > k) i += 1;
      const cell = partOf(c) === PART_CELL, s = styleOf(c), right = i + (cell ? mem.readI32(s, S_COLUMN_GAP) : 1), bottom = cell ? Math.min(last, k + mem.readI32(s, S_ROW_GAP)) : k + 1;
      for (; columns < right; columns++) { scratchTake(4); mem.writeI32(busy, columns * 4, 0); }
      for (; i < right; i++) mem.writeI32(busy, i * 4, bottom);
    }
  }
  scratchReset(mark);
  return columns;
}

// The cell looked at last: those of a row come one after the other.
let atRow = 0, atCell = 0, atColumn = 0, cellGrid = 0, cellSlot = 0;
export function forgetCell(): void { atRow = 0; atCell = 0; }
// Finds the slot of a cell. Returns whether its table has borders.
function findCell(c: number): boolean {
  const up = c - mem.readI32(c, N_UP) * NODE;
  if (up !== atRow || c < atCell) {
    let t = up;
    while ((mem.readI32(styleOf(t), S_PART) & PART_BITS) !== PART_TABLE) t -= mem.readI32(t, N_UP) * NODE;
    cellGrid = gridOf(t);
    if (cellGrid === 0) { atRow = 0; return false; }
    const row = partOf(up) === PART_ROW;
    atRow = row ? up : 0;
    atCell = up + NODE;
    atColumn = 0;
    let k = row ? mem.readI32(marginTable, mem.readI32(up, N_EXTRA) * MARGIN) : 0;
    if (!row) {
      const mark = scratchMark(), rows = readRows(t), place = (c - t) / NODE;
      for (let at = scratch + mark; k < rows - 1 && (place < mem.readI32(at, R_FROM) || place >= mem.readI32(at, R_STOP)); at += ROW) k += 1;
      atCell = t + mem.readI32(scratch + mark + k * ROW, R_FROM) * NODE;
      scratchReset(mark);
    }
    cellSlot = slotOf(cellGrid, mem.readI32(cellGrid, H_COLUMNS), k, 0);
  }
  const columns = mem.readI32(cellGrid, H_COLUMNS), stop = c + NODE;
  for (let at = solid(atCell, stop); ; at = solid(cellEnd(at, stop), stop)) {
    while (atColumn < columns && (mem.readI32(cellSlot + atColumn * SLOT, 4) & COVERED) !== 0) atColumn += 1;
    atCell = at;
    if (at >= c) return true;
    atColumn += partOf(at) === PART_CELL ? mem.readI32(styleOf(at), S_COLUMN_GAP) : 1;
  }
}
// While a cell is measured it has a style of its own, with half of the borders around it, in one of the last records: a cell inside of it takes the one
// before. Returns the style it had, for `strip`, or 0.
const MOST_WORN = 32;
let worn = 0;
// The percentages of its padding are of the width around, that only counts when that one is KNOWN.
export function wear(c: number, known: boolean): number {
  const id = mem.readI32(c, N_STYLE), s = styleTable + id * STYLE;
  if ((mem.readI32(s, S_PART) & (PART_BITS | COLLAPSED)) !== (PART_CELL | COLLAPSED) || id > LAST_STYLE - MOST_WORN || worn === MOST_WORN || !findCell(c)) return 0;
  const columns = mem.readI32(cellGrid, H_COLUMNS), rows = mem.readI32(cellGrid, H_ROWS), step = (columns + 1) * SLOT, first = cellSlot + atColumn * SLOT, across = Math.min(columns - atColumn, mem.readI32(s, S_COLUMN_GAP));
  const along = Math.min(rows - (cellSlot - cellGrid - HEAD) / step, mem.readI32(s, S_ROW_GAP));
  let top = 0, right = 0, bottom = 0, left = 0, k = 0;
  for (let at = first; k < along && (k === 0 || (mem.readI32(at, 4) & COVERED) !== 0); k++, at += step) { left = Math.max(left, widthOf(at)); right = Math.max(right, widthOf(at + across * SLOT)); }
  for (let i = 0; i < across; i++) { top = Math.max(top, widthOf(first + i * SLOT + EDGE)); bottom = Math.max(bottom, widthOf(first + k * step + i * SLOT + EDGE)); }
  if ((top | right | bottom | left) === 0) return 0;
  const own = LAST_STYLE - worn, to = styleTable + own * STYLE, container = known ? Math.max(0, mem.readI32(c, N_CONTAINER)) : 0;
  mem.copy(to, s, STYLE);
  for (let i = 0; i < 4; i++) {
    const half = (i === 0 ? top : i === 1 ? right : i === 2 ? bottom : left) * PX >> 1, padding = mem.readI32(s, S_IT + i * 4);
    mem.writeI32(to, S_BT + i * 4, lengthWord(half));
    mem.writeI32(to, S_IT + i * 4, lengthWord(resolve(padding, container) + half));
  }
  if ((mem.readI32(s, S_FLAGS) & F_RATIO_BORDER) === 0) {
    const wide = (left + right) * PX >> 1, tall = (top + bottom) * PX >> 1;
    for (const at of [S_W, S_MIN_W, S_MAX_W]) mem.writeI32(to, at, longer(mem.readI32(s, at), wide));
    for (const at of [S_H, S_MIN_H, S_MAX_H]) mem.writeI32(to, at, longer(mem.readI32(s, at), tall));
  }
  worn += 1;
  mem.writeI32(c, N_STYLE, own);
  return id;
}
export function strip(c: number, id: number): void { if (id !== 0) { worn -= 1; mem.writeI32(c, N_STYLE, id); } }
// A length in px with something more; a percentage and a keyword stay as they are.
export function longer(word: number, by: number): number { return (word & 1) !== 0 || word === AUTO_WORD || word <= lengthWord(FIT_CONTENT) ? word : word + lengthWord(by); }

// Where the columns and the rows are, for the painting.
export function placeColumn(grid: number, i: number, x: number): void { if (grid !== 0 && i <= mem.readI32(grid, H_COLUMNS)) mem.writeI32(startsOf(grid), i * 4, x); }
export function placeRows(n: number, below: number): void {
  const grid = gridOf(n);
  if (grid === 0) return;
  const mark = scratchMark(), rows = readRows(n), ys = startsOf(grid) + (mem.readI32(grid, H_COLUMNS) + 1) * 4;
  let y = 0;
  for (let k = 0, row = scratch + mark; k < rows; k++, row += ROW) {
    const r = n + mem.readI32(row, R_FROM) * NODE, group = mem.readI32(row, R_GROUP);
    y = mem.readI32(r, N_Y) + (group === 0 ? 0 : mem.readI32(n + group * NODE, N_Y));
    mem.writeI32(ys, k * 4, y);
    y += mem.readI32(r, N_H);
  }
  mem.writeI32(ys, rows * 4, y);
  mem.writeI32(grid, H_BELOW, below);
  scratchReset(mark);
}

// The painting, over the cells. Where edges meet, the strongest of the four has the corner and the others stop beside it. Of two as strong the one whose
// box comes first has it, and those of the same box all do: a translucent one is darker there.
const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
// The boxes around a corner are 0 and 1 over it, 2 and 3 under it.
function rankOf(edge: number, first: number, second: number, one: number, other: number): number {
  const word = mem.readI32(edge, 4), from = (word >> FROM) & 7, after = (word & SECOND) !== 0, box = after ? second : first;
  const place = from === OF_CELL ? (after ? other : one) : from === OF_TABLE ? 0 : from === OF_ROW || from === OF_GROUP ? box >> 1 : box & 1;
  return (word & 4080) === 0 ? 0 : ((word & 4095) << 5) | (31 - from * 4 - place);
}
// Whether the edge that goes this WAY from the corner before a slot, on its row and column, has that corner.
function hasCorner(at: number, step: number, k: number, i: number, way: number): boolean {
  const up = k === 0 ? 0 : mem.readI32(at - step, 4), left = i === 0 ? 0 : mem.readI32(at - SLOT + EDGE, 4), right = mem.readI32(at + EDGE, 4), down = mem.readI32(at, 4);
  // A cell over many of them is one box.
  const b = (up & INNER) !== 0 ? 0 : 1, c = (left & INNER) !== 0 ? 0 : 2, d = (right & INNER) !== 0 ? b : (down & INNER) !== 0 ? c : 3;
  const ups = up === 0 ? 0 : rankOf(at - step, 0, 1, 0, b), rights = rankOf(at + EDGE, 1, 3, b, d), downs = rankOf(at, 2, 3, c, d), lefts = left === 0 ? 0 : rankOf(at - SLOT + EDGE, 0, 2, 0, c);
  return Math.max(ups, rights, downs, lefts) === (way === UP ? ups : way === RIGHT ? rights : way === DOWN ? downs : lefts);
}
// The first of the places in a list that is after V.
function firstAfter(list: number, count: number, v: number): number {
  let low = 0, high = count;
  while (low < high) { const at = (low + high) >> 1; if (mem.readI32(list, at * 4) > v) high = at; else low = at + 1; }
  return low;
}
function lineAt(place: number, wide: number): number { return edge(place - (wide * PX >> 1)); }
function plain(l: number, t: number, r: number, b: number, color: number, bits: number): void {
  const q = newQuad(l, t, r, b, bits);
  if (q !== 0) mem.writeI32(q, Q_FILL, color);
}
// One that goes along, in device px. DOWN: from the top to the bottom.
function paintEdge(from: number, to: number, side: number, thick: number, border: number, down: boolean, space: number): void {
  const color = mem.readI32(border, 0), style = mem.readI32(border, 4) & 15, l = down ? side : from, t = down ? from : side, r = down ? side + thick : to, b = down ? to : side + thick;
  if (color >>> 24 === 0) return;
  const bits = (mem.readF32(spaceTable + space * SPACE, S_MATRIX) === 0 ? Q_RECT : Q_BOX) | (space << 16);
  if (style === DOTTED || style === DASHED) { paintDashes(l, t, r, b, down ? 3 : 0, style === DOTTED ? 2 : 1, color, thick, 0, 0, thick, false, space << 16); return; }
  const relief = style < DOTTED, part = style === DOUBLE ? Math.floor((thick + 1) / 3) : (thick + 1) >> 1;
  if (style === SOLID || thick === 1 || (style === DOUBLE && thick === 2)) { plain(l, t, r, b, color, bits); return; }
  const first = relief ? reliefOf(color, style !== RIDGE) : color, second = relief ? reliefOf(color, style === RIDGE) : color, rest = relief ? thick - part : part;
  if (down) { plain(l, t, l + part, b, first, bits); plain(r - rest, t, r, b, second, bits); } else { plain(l, t, r, t + part, first, bits); plain(l, b - rest, r, b, second, bits); }
}
export function paintBorders(n: number, x: number, y: number, space: number): void {
  const grid = gridOf(n);
  if (grid === 0) return;
  const rows = mem.readI32(grid, H_ROWS), columns = mem.readI32(grid, H_COLUMNS), step = (columns + 1) * SLOT, xs = startsOf(grid), ys = xs + (columns + 1) * 4, bounds = spaceBounds + space * 16, far = mem.readI32(grid, H_WIDEST) * PX;
  // The lines that are in view, with those that go through it.
  const left = Math.max(0, firstAfter(xs, columns + 1, mem.readI32(bounds, 0) - x - far) - 1), right = Math.min(columns, firstAfter(xs, columns + 1, mem.readI32(bounds, 8) - x + far));
  const top = Math.max(0, firstAfter(ys, rows + 1, mem.readI32(bounds, 4) - y - far) - 1), bottom = Math.min(rows, firstAfter(ys, rows + 1, mem.readI32(bounds, 12) - y + far));
  // One slot after the other, as they are over each other in Chrome: the edge that goes down and then the one across.
  for (let k = top; k <= bottom; k++) for (let i = left; i <= right; i++) {
    const at = slotOf(grid, columns, k, i);
    if (k < bottom) paintFrom(at, step, k, i, k === top, bottom, true, y, ys, x + mem.readI32(xs, i * 4), space);
    if (i < right) paintFrom(at, step, k, i, i === left, right, false, x, xs, y + mem.readI32(ys, k * 4), space);
  }
}
// Whether the edge before a corner and the one after it are a single rect: plain ones alike that have the corner.
function goesOn(at: number, step: number, k: number, i: number, down: boolean): boolean {
  const next = at + (down ? 0 : EDGE), before = next - (down ? step : SLOT);
  return (mem.readI32(next, 4) & 15) === SOLID && mem.readI32(next, 0) >>> 24 === 255 && mem.readI32(next, 0) === mem.readI32(before, 0) && ((mem.readI32(next, 4) ^ mem.readI32(before, 4)) & 4095) === 0
    && (hasCorner(at, step, k, i, down ? DOWN : RIGHT) || hasCorner(at, step, k, i, down ? UP : LEFT));
}
// The edge that starts at the corner before a slot, up to LAST, if it is not part of the one before.
function paintFrom(at: number, step: number, k: number, i: number, first: boolean, last: number, down: boolean, shift: number, starts: number, over: number, space: number): void {
  const border = at + (down ? 0 : EDGE), wide = widthOf(border), next = down ? step : SLOT, place = down ? k : i;
  if (wide === 0 || (!first && goesOn(at, step, k, i, down))) return;
  let to = 1;
  while (place + to < last && goesOn(at + to * next, step, down ? k + to : k, down ? i : i + to, down)) to += 1;
  const end = at + to * next, endRow = down ? k + to : k, endColumn = down ? i : i + to;
  paintEdge(cornerAt(at, step, down, k, i, shift + mem.readI32(starts, place * 4), !hasCorner(at, step, k, i, down ? DOWN : RIGHT)),
    cornerAt(end, step, down, endRow, endColumn, shift + mem.readI32(starts, (place + to) * 4), hasCorner(end, step, endRow, endColumn, down ? UP : LEFT)), lineAt(over, wide), borderEdge(wide * PX), border, down, space);
}
// Where an edge begins or ends at a corner: on one side or the other (LATE) of the widest of those that go through it.
function cornerAt(at: number, step: number, down: boolean, k: number, i: number, place: number, late: boolean): number {
  const wide = down ? Math.max(i === 0 ? 0 : widthOf(at - SLOT + EDGE), widthOf(at + EDGE)) : Math.max(k === 0 ? 0 : widthOf(at - step), widthOf(at));
  const from = lineAt(place, wide);
  return late && wide > 0 ? from + borderEdge(wide * PX) : from;
}
