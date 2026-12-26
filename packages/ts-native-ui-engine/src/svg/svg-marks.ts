// What a drawing leaves on the screen at one size, as marks: where a shape covers whole pixels, a rect of its color; along its edges, a
// mask of one byte per pixel. The cost of a drawing follows the length of its edges and not its area (the sparse strips of Levien and
// Stampfl), and it is painted with the quads that boxes and text are made of. The marks of one shape never overlap.
import { mem } from "native:mem";
import { forgetRegion, reserveRegion } from "../box-tree/memory";

// MARK (24 bytes): x, y, width, height, left and top in the masks (u16); the kind, and whether the color is that of the text around it
// (u16 each); the color (rgba8, alpha times what is covered). OPEN .. CLOSE: a group, whose opacity is the alpha of OPEN.
export const MARK = 24;
export const M_X = 0, M_Y = 2, M_W = 4, M_H = 6, M_U = 8, M_V = 10, M_KIND = 12, M_INKED = 14, M_COLOR = 16;
export const MARK_SOLID = 0, MARK_MASK = 1, MARK_OPEN = 2, MARK_CLOSE = 3;
const MARKS = 1 << 17;
export const markTable = reserveRegion(MARK * MARKS);
const sortTable = reserveRegion(MARK * MARKS);
export let markCount = 0;
// The masks, side by side. One sheet of glyphs takes them as they are.
export const MASK_WIDTH = 1016, MASK_HEIGHT = 1024;
export const maskTable = reserveRegion(MASK_WIDTH * MASK_HEIGHT);
export let maskHeight = 0, maskRight = 0;
let maskX = 0, maskY = 0;
// More than fits: the drawing has to be made at a smaller size.
export let marksLost = false;
// How many shapes there are, and whether a group is left.
export let shapeCount = 0, groupsLeft = 0;

/** What the raster says of a row: how the coverage changes from one pixel to the next (f64), and in which cells of 8 pixels it does. */
// Up to this side a shape is one mask: what is inside of it is not worth a rect.
export const SMALL_DRAWING = 64;
export const CELL = 8, MOST_WIDE = 1 << 13;
export const stepTable = reserveRegion(8 * (MOST_WIDE + 2 * CELL)), touchedTable = reserveRegion(MOST_WIDE / CELL + 4);

// The rows in hand: their bytes, and of each cell how many of them are full, plus MIXED for each one that is neither full nor empty.
const BAND = 16, TALL = 256, STRIDE = MOST_WIDE + 2 * CELL, MIXED = 1 << 16;
const bandTable = reserveRegion(STRIDE * TALL), cellTable = reserveRegion(4 * (MOST_WIDE / CELL + 4));
let bandTop = 0, bandRows = 0, bandFrom = 0, bandTo = -1, bandMost = BAND, whole = false;
let wide = 0, first = 0, red = 0, inked = 0, strength = 1;

export function clearMarks(): void { markCount = maskHeight = maskRight = maskX = maskY = shapeCount = groupsLeft = 0; marksLost = false; }
function byteOf(part: number): number { return part >= 1 ? 255 : part <= 0 ? 0 : Math.floor(part * 255 + 0.5); }
// What comes out of adding and taking away is only nearly whole.
function byteCovered(sum: number): number { return sum > 0.999999 ? 255 : sum < 0.000001 ? 0 : Math.floor(sum * 255 + 0.5); }

function addMark(kind: number, x: number, y: number, w: number, h: number, u: number, v: number, alpha: number): void {
  if (markCount === MARKS) { marksLost = true; return; }
  const at = markTable + markCount * MARK;
  markCount += 1;
  mem.writeU16(at, M_X, x);
  mem.writeU16(at, M_Y, y);
  mem.writeU16(at, M_W, w);
  mem.writeU16(at, M_H, h);
  mem.writeU16(at, M_U, u);
  mem.writeU16(at, M_V, v);
  mem.writeU16(at, M_KIND, kind);
  mem.writeU16(at, M_INKED, inked);
  mem.writeI32(at, M_COLOR, red | (alpha << 24));
}

/** Starts a shape of one color (parts 0..1). A small one is a single mask. `ink`: the color is that of the text, and only alpha counts. */
export function startShape(width: number, r: number, g: number, b: number, alpha: number, ink: boolean, small: boolean): void {
  wide = width;
  first = markCount;
  red = ink ? 0 : byteOf(r) | (byteOf(g) << 8) | (byteOf(b) << 16);
  strength = alpha;
  inked = ink ? 1 : 0;
  whole = small;
  bandMost = small ? TALL : BAND;
}
/** Whole rects first, then the see-through ones, then the masks: they do not overlap, and the GPU changes program only twice. */
export function endShape(): void {
  endBand();
  const count = markCount - first, from = markTable + first * MARK;
  if (count === 0) return;
  shapeCount += 1;
  if (count === 1) return;
  mem.copy(sortTable, from, count * MARK);
  let to = from;
  for (let turn = 0; turn < 3; turn += 1) {
    for (let i = 0; i < count; i += 1) {
      const at = sortTable + i * MARK, own = mem.readU16(at, M_KIND) === MARK_MASK ? 2 : mem.readU8(at, M_COLOR + 3) === 255 ? 0 : 1;
      if (own !== turn) continue;
      for (let j = 0; j < MARK; j += 4) mem.writeI32(to, j, mem.readI32(at, j));
      to += MARK;
    }
  }
}
export function openGroup(opacity: number): number {
  groupsLeft += 1;
  inked = red = 0;
  addMark(MARK_OPEN, 0, 0, 0, 0, 0, 0, byteOf(opacity));
  return markCount - 1;
}
/** `shapes`: how many there were before the group. One alone fades by its own color; with nothing in it, the group goes. */
export function closeGroup(open: number, shapes: number, groups: number, opacity: number): void {
  if (shapeCount - shapes > 1 || groupsLeft - groups > 1) {
    inked = red = 0;
    addMark(MARK_CLOSE, 0, 0, 0, 0, 0, 0, 0);
    return;
  }
  groupsLeft -= 1;
  markCount -= 1;
  for (let i = open; i < markCount; i += 1) {
    const to = markTable + i * MARK;
    for (let j = 0; j < MARK; j += 4) mem.writeI32(to, j, mem.readI32(to + MARK, j));
    mem.writeU8(to, M_COLOR + 3, Math.floor(mem.readU8(to, M_COLOR + 3) * opacity + 0.5));
  }
}

/** A row, from the pixel `from` to `to`, with what the raster left in the table of steps. */
export function markRow(y: number, from: number, to: number): void {
  if (bandRows === bandMost) endBand();
  if (from >= to) { if (bandRows > 0) bandRows += 1; return; }
  if (bandRows === 0) { bandTop = y; bandFrom = 1 << 30; bandTo = -1; }
  const row = bandTable + bandRows * STRIDE, a = from >> 3, b = to >> 3;
  let sum = 0;
  for (let c = a; c <= b; c += 1) {
    const cell = cellTable + c * 4, x = c * CELL;
    if (mem.readU8(touchedTable, c) === 0) {
      const v = byteCovered(sum);
      if (v === 0) continue;
      const four = v | (v << 8) | (v << 16) | (v << 24);
      mem.writeI32(row, x, four);
      mem.writeI32(row, x + 4, four);
      mem.writeI32(cell, 0, mem.readI32(cell, 0) + (v === 255 ? 1 : MIXED));
      continue;
    }
    mem.writeU8(touchedTable, c, 0);
    mem.writeI32(cell, 0, mem.readI32(cell, 0) + MIXED);
    for (let i = x; i < x + CELL; i += 1) {
      sum += mem.readF64(stepTable, i * 8);
      mem.writeF64(stepTable, i * 8, 0);
      mem.writeU8(row, i, byteCovered(sum));
    }
  }
  if (a < bandFrom) bandFrom = a;
  if (b > bandTo) bandTo = b;
  bandRows += 1;
}
/** Rows that are all the same: rects, as tall as they are many. */
export function markRows(y: number, rows: number, from: number, to: number): void {
  endBand();
  let sum = 0, start = from, value = 0;
  for (let x = from & ~7; x <= to; x += CELL) {
    if (mem.readU8(touchedTable, x >> 3) === 0) continue;
    mem.writeU8(touchedTable, x >> 3, 0);
    for (let i = x; i < x + CELL; i += 1) {
      const step = mem.readF64(stepTable, i * 8);
      if (step === 0) continue;
      mem.writeF64(stepTable, i * 8, 0);
      sum += step;
      const v = byteCovered(sum);
      if (v === value) continue;
      if (value > 0) solid(start, y, i, rows, value);
      start = i;
      value = v;
    }
  }
  if (value > 0) solid(start, y, wide, rows, value);
}
function solid(from: number, y: number, to: number, rows: number, value: number): void {
  const end = to < wide ? to : wide;
  if (from < end) addMark(MARK_SOLID, from, y, end - from, rows, 0, 0, byteOf(strength * (value / 255)));
}

// Fewer full cells than this between two masks are not worth a rect, nor is one empty cell worth a hole.
const FULL_RUN = 4;
function kindOf(c: number): number { const v = mem.readI32(cellTable, c * 4); return v === 0 ? 0 : v === bandRows ? 1 : 2; }
function endBand(): void {
  if (bandRows === 0) return;
  if (whole) mask(bandFrom, bandTo + 1);
  else for (let c = bandFrom; c <= bandTo;) {
    const kind = kindOf(c);
    let to = c + 1;
    if (kind === 0) { c = to; continue; }
    if (kind === 1) {
      while (to <= bandTo && kindOf(to) === 1) to += 1;
      solid(c * CELL, bandTop, to * CELL, bandRows, 255);
      c = to;
      continue;
    }
    while (to <= bandTo) {
      const next = kindOf(to);
      let end = to + 1;
      if (next !== 2) {
        while (end <= bandTo && kindOf(end) === next) end += 1;
        if (end > bandTo || end - to >= (next === 1 ? FULL_RUN : 2) || kindOf(end) !== 2) break;
      }
      to = end;
    }
    mask(c, to);
    c = to;
  }
  for (let c = bandFrom; c <= bandTo; c += 1) mem.writeI32(cellTable, c * 4, 0);
  for (let i = 0; i < bandRows; i += 1) mem.fill(bandTable + i * STRIDE + bandFrom * CELL, 0, (bandTo + 1 - bandFrom) * CELL);
  bandRows = 0;
}
// The bytes of some cells, taken to where the masks are.
function mask(from: number, to: number): void {
  for (let c = from; c < to; c += MASK_WIDTH / CELL) {
    const x = c * CELL, w = Math.min((to - c) * CELL, MASK_WIDTH);
    if (x >= wide) return;
    if (maskX + w > MASK_WIDTH) { maskX = 0; maskY = maskHeight; }
    if (maskY + bandRows > MASK_HEIGHT) { marksLost = true; return; }
    if (maskY + bandRows > maskHeight) maskHeight = maskY + bandRows;
    for (let i = 0; i < bandRows; i += 1) mem.copy(maskTable + (maskY + i) * MASK_WIDTH + maskX, bandTable + i * STRIDE + x, w);
    addMark(MARK_MASK, x, bandTop, x + w > wide ? wide - x : w, bandRows, maskX, maskY, byteOf(strength));
    maskX += w;
    if (maskX > maskRight) maskRight = maskX;
  }
}

// ---- the same marks as a picture, for what is turned or scaled as one piece --------------------------------------------------

const LAYERS_BYTES = 1 << 27;
const layerTable = reserveRegion(LAYERS_BYTES);
function times(a: number, b: number): number { const t = a * b + 128; return (t + (t >> 8)) >> 8; }
// A color (not yet times ALPHA) over a pixel, whose colors are times their alpha.
function lay(at: number, color: number, alpha: number): void {
  const keep = 255 - alpha;
  mem.writeU8(at, 0, times(color & 255, alpha) + times(mem.readU8(at, 0), keep));
  mem.writeU8(at, 1, times((color >> 8) & 255, alpha) + times(mem.readU8(at, 1), keep));
  mem.writeU8(at, 2, times((color >> 16) & 255, alpha) + times(mem.readU8(at, 2), keep));
  mem.writeU8(at, 3, alpha + times(mem.readU8(at, 3), keep));
}
/** Puts the marks together in `width` x `height` pixels of rgba8, with colors times their alpha, and says where they are (0: too large). */
export function layMarks(width: number, height: number, ink: number): number {
  const bytes = width * height * 4;
  let depth = 0;
  if (bytes > LAYERS_BYTES) return 0;
  mem.fill(layerTable, 0, bytes);
  for (let m = 0; m < markCount; m += 1) {
    const mark = markTable + m * MARK, kind = mem.readU16(mark, M_KIND), own = mem.readI32(mark, M_COLOR), layer = layerTable + depth * bytes;
    if (kind === MARK_OPEN) {
      if ((depth + 2) * bytes > LAYERS_BYTES) return 0;
      depth += 1;
      mem.fill(layer + bytes, 0, bytes);
      // The opacity waits where the group ends.
      openAlpha[depth] = own >>> 24;
      continue;
    }
    if (kind === MARK_CLOSE) {
      depth -= 1;
      layLayer(layer - bytes, layer, bytes, openAlpha[depth + 1] ?? 255);
      continue;
    }
    const color = mem.readU16(mark, M_INKED) === 1 ? ink : own, alpha = mem.readU16(mark, M_INKED) === 1 ? times(own >>> 24, ink >>> 24) : own >>> 24;
    const x = mem.readU16(mark, M_X), y = mem.readU16(mark, M_Y), w = mem.readU16(mark, M_W), h = mem.readU16(mark, M_H);
    const masks = maskTable + mem.readU16(mark, M_V) * MASK_WIDTH + mem.readU16(mark, M_U), opaque = (color & 0xffffff) | (255 << 24);
    for (let i = 0; i < h; i += 1) {
      const row = layer + ((y + i) * width + x) * 4;
      if (kind === MARK_SOLID && alpha === 255) { for (let j = 0; j < w; j += 1) mem.writeI32(row, j * 4, opaque); continue; }
      if (kind === MARK_SOLID) { for (let j = 0; j < w; j += 1) lay(row + j * 4, color, alpha); continue; }
      for (let j = 0; j < w; j += 1) {
        const covered = mem.readU8(masks, i * MASK_WIDTH + j);
        if (covered > 0) lay(row + j * 4, color, times(covered, alpha));
      }
    }
  }
  return layerTable;
}
const openAlpha: number[] = [255];
function layLayer(to: number, from: number, bytes: number, opacity: number): void {
  for (let i = 0; i < bytes; i += 4) {
    const alpha = times(mem.readU8(from, i + 3), opacity), keep = 255 - alpha;
    if (alpha === 0) continue;
    mem.writeU8(to, i, times(mem.readU8(from, i), opacity) + times(mem.readU8(to, i), keep));
    mem.writeU8(to, i + 1, times(mem.readU8(from, i + 1), opacity) + times(mem.readU8(to, i + 1), keep));
    mem.writeU8(to, i + 2, times(mem.readU8(from, i + 2), opacity) + times(mem.readU8(to, i + 2), keep));
    mem.writeU8(to, i + 3, alpha + times(mem.readU8(to, i + 3), keep));
  }
}
/** The picture as a texture has it: rgba8, colors not times the alpha. */
export function writeColors(layer: number, pixels: number, address: number): void {
  for (let i = 0; i < pixels * 4; i += 4) {
    const four = mem.readI32(layer, i), a = four >>> 24;
    if (a === 255 || a === 0) { mem.writeI32(address, i, four); continue; }
    const half = a >> 1;
    mem.writeU8(address, i, Math.min(255, Math.floor(((four & 255) * 255 + half) / a)));
    mem.writeU8(address, i + 1, Math.min(255, Math.floor((((four >> 8) & 255) * 255 + half) / a)));
    mem.writeU8(address, i + 2, Math.min(255, Math.floor((((four >> 16) & 255) * 255 + half) / a)));
    mem.writeU8(address, i + 3, a);
  }
}
/** Only its alpha, a byte per pixel. */
export function writeCoverage(layer: number, pixels: number, address: number): void {
  for (let i = 0; i < pixels; i += 1) mem.writeU8(address, i, mem.readU8(layer, i * 4 + 3));
}
/** A large picture does not keep the memory it was made in. */
export function forgetLayers(bytes: number): void { if (bytes > 1 << 18) forgetRegion(layerTable, Math.min(LAYERS_BYTES, bytes * 4)); }
