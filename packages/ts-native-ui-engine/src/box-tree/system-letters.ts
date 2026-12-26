// The letters that no face of the app has: other alphabets, ideographs, emoji. The system measures and draws each one once, and from there on
// a letter is a number. Whoever knows the system says how (`setSystemLetters`), before the first text; with nobody, there are none.
import "native:string";
import { mem } from "native:mem";
import { FONT_FACE_SANS_SERIF, spareFace } from "../text/faces";
import { isHidden, needsNeighbours } from "../text/letters";
import { reserveRegion } from "./memory";

// The letter is COUNT bytes of UTF-8 at BYTES.
export interface SystemLetters {
  // How wide it is, in font sizes; below zero, the system does not have it.
  measure(bytes: number, count: number, bold: boolean): number;
  // Draws it SYSTEM_SIZE px tall in a clean canvas, with the pen at (PEN_X, PEN_Y) from the top. Returns 0 when there is nothing to see, 1 for how
  // much of each texel it covers, a byte each, and 2 for a drawing with its own colors: red, green, blue and alpha, the first three multiplied by it.
  draw(bytes: number, count: number, bold: boolean, canvas: number): number;
}
export const SYSTEM_SIZE = 36, CANVAS_WIDTH = 160, CANVAS_HEIGHT = 96, PEN_X = 40, PEN_Y = 64;
let system: SystemLetters | undefined;
export function setSystemLetters(letters: SystemLetters | undefined): void { system = letters; }
export function hasSystemLetters(): boolean { return system !== undefined; }

// SLOT: where its bytes are, how many, bold, the next one with the same hash, width in font sizes (f32), what `ink.ts` has for it in this sheet
// and which sheet that is; its drawing: NOT_YET, or none to see, or a shape, or one in color; how far that is from the pen, across and down, and
// its place in `systemMasks`: left, top, width and height, with an empty texel around it.
const SLOT = 56, SLOTS = 1 << 16, L_BYTES = 0, L_COUNT = 4, L_BOLD = 8, L_NEXT = 12, L_WIDE = 16;
export const L_INKS = 20, L_TURN = 24, L_DRAWN = 28, L_LEFT = 32, L_TOP = 36, L_X = 40, L_Y = 44, L_W = 48, L_H = 52;
const NOT_YET = 0;
export const DRAWN_NONE = 1, DRAWN_SHAPE = 2, DRAWN_COLOR = 3;
const slotTable = reserveRegion(SLOT * SLOTS);
const HASHES = 4096, hashTable = reserveRegion(HASHES * 4);
const WORDS = 1 << 21, wordTable = reserveRegion(WORDS);
let slotCount = 1, wordTop = 0;

// The number of the letter of TEXT that starts at START and ends at END, whose first code point is POINT. 0: the system does not have it.
export function systemLetter(text: string, start: number, point: number, end: number, face: number): number {
  if (system === undefined || needsNeighbours(point)) return 0;
  const count = end - start, bold = spareFace(face) === FONT_FACE_SANS_SERIF ? 0 : 1;
  let hash = bold;
  for (let i = start; i < end; i++) hash = (hash * 31 + text.byteAt(i)) & 0xffffff;
  const bucket = hashTable + (hash & (HASHES - 1)) * 4;
  for (let slot = mem.readI32(bucket, 0); slot !== 0; slot = mem.readI32(slotTable, slot * SLOT + L_NEXT)) {
    const own = slotTable + slot * SLOT;
    if (mem.readI32(own, L_COUNT) !== count || mem.readI32(own, L_BOLD) !== bold) continue;
    const bytes = wordTable + mem.readI32(own, L_BYTES);
    let same = 0;
    while (same < count && mem.readU8(bytes, same) === text.byteAt(start + same)) same += 1;
    if (same === count) return mem.readF32(own, L_WIDE) < 0 ? 0 : slot;
  }
  if (slotCount === SLOTS || wordTop + count > WORDS) return 0;
  const slot = slotCount, own = slotTable + slot * SLOT, bytes = wordTable + wordTop;
  for (let i = 0; i < count; i++) mem.writeU8(bytes, i, text.byteAt(start + i));
  const hidden = isHidden(point), wide = hidden ? 0 : system.measure(bytes, count, bold !== 0);
  mem.writeI32(own, L_BYTES, wordTop);
  mem.writeI32(own, L_COUNT, count);
  mem.writeI32(own, L_BOLD, bold);
  mem.writeI32(own, L_NEXT, mem.readI32(bucket, 0));
  mem.writeF32(own, L_WIDE, wide);
  if (hidden) mem.writeI32(own, L_DRAWN, DRAWN_NONE);
  mem.writeI32(bucket, 0, slot);
  slotCount += 1;
  wordTop += count;
  return wide < 0 ? 0 : slot;
}
// In the units of a face.
export function systemWidth(slot: number, baseSize: number): number { return Math.round(mem.readF32(slotTable, slot * SLOT + L_WIDE) * baseSize) & 65535; }
export function slotAt(slot: number): number { return slotTable + slot * SLOT; }

// The drawings, one beside the other: a sheet to copy from, like the atlas of a face. Only the pages with something in them take memory.
export const SYSTEM_WIDTH = 1024, SYSTEM_HEIGHT = 1 << 14;
export const systemMasks = reserveRegion(SYSTEM_WIDTH * SYSTEM_HEIGHT);
// Those in color, in the same places, from the first one on: `systemMasks` has the shape of them, for a shadow.
export let systemColors = 0;
let canvas = 0, shelfX = 0, shelfY = 0, shelfH = 0;
// Asks the system for the drawing of a letter, the first time that it is painted. With nothing to see, or no room for it, there is none.
export function drawSystemLetter(slot: number): void {
  const own = slotTable + slot * SLOT;
  if (system === undefined || mem.readI32(own, L_DRAWN) !== NOT_YET) return;
  mem.writeI32(own, L_DRAWN, DRAWN_NONE);
  if (canvas === 0) canvas = reserveRegion(CANVAS_WIDTH * CANVAS_HEIGHT * 5);
  mem.fill(canvas, 0, CANVAS_WIDTH * CANVAS_HEIGHT * 4);
  const kind = system.draw(wordTable + mem.readI32(own, L_BYTES), mem.readI32(own, L_COUNT), mem.readI32(own, L_BOLD) !== 0, canvas);
  if (kind === 0) return;
  let shape = canvas;
  if (kind === 2) {
    shape = canvas + CANVAS_WIDTH * CANVAS_HEIGHT * 4;
    for (let i = 0; i < CANVAS_WIDTH * CANVAS_HEIGHT; i++) mem.writeU8(shape, i, mem.readU8(canvas, i * 4 + 3));
    if (systemColors === 0) systemColors = reserveRegion(SYSTEM_WIDTH * SYSTEM_HEIGHT * 4);
  }
  let left = CANVAS_WIDTH, right = -1, top = -1, bottom = -1;
  for (let y = 0; y < CANVAS_HEIGHT; y++) {
    const row = shape + y * CANVAS_WIDTH;
    let x = 0, end = CANVAS_WIDTH;
    while (x < CANVAS_WIDTH && mem.readU8(row, x) === 0) x += 1;
    if (x === CANVAS_WIDTH) continue;
    while (mem.readU8(row, end - 1) === 0) end -= 1;
    if (top < 0) top = y;
    bottom = y;
    if (x < left) left = x;
    if (end > right) right = end;
  }
  if (top < 0) return;
  const w = right - left + 2, h = bottom - top + 3;
  if (shelfX + w > SYSTEM_WIDTH) { shelfX = 0; shelfY += shelfH; shelfH = 0; }
  if (shelfY + h > SYSTEM_HEIGHT) return;
  for (let y = 0; y < h - 2; y++) {
    const to = (shelfY + 1 + y) * SYSTEM_WIDTH + shelfX + 1, from = (top + y) * CANVAS_WIDTH + left;
    mem.copy(systemMasks + to, shape + from, w - 2);
    if (kind === 2) mem.copy(systemColors + to * 4, canvas + from * 4, (w - 2) * 4);
  }
  mem.writeI32(own, L_DRAWN, kind === 2 ? DRAWN_COLOR : DRAWN_SHAPE);
  mem.writeI32(own, L_LEFT, left - 1 - PEN_X);
  mem.writeI32(own, L_TOP, top - 1 - PEN_Y);
  mem.writeI32(own, L_X, shelfX);
  mem.writeI32(own, L_Y, shelfY);
  mem.writeI32(own, L_W, w);
  mem.writeI32(own, L_H, h);
  shelfX += w;
  if (h > shelfH) shelfH = h;
}
