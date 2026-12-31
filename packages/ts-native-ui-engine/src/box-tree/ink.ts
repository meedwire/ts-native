// The letters on the screen: each is drawn from its outline at the size in px that it has there, once, and kept in the sheet, that is a texture.
// A letter that falls between two px is another drawing, to the quarter of a px in a small text. See TS_NATIVE_UI_TEXT_FLOW.md.
import { mem } from "native:mem";
import { TABULAR_FACE, fontFaceMetrics, spareFace } from "../text/faces";
import { reserveRegion } from "./memory";
import { boxHeight, boxLeft, boxTop, boxWidth, loadOutlines, measureOutline } from "./outlines";
import { Y_HEIGHT, Y_SIGMA, Y_STEP, Y_TAIL, Y_WIDTH } from "./soften";
import { DRAWN_COLOR, DRAWN_NONE, L_DRAWN, L_H, L_INKS, L_LEFT, L_TOP, L_TURN, L_W, L_X, L_Y, SYSTEM_SIZE, drawSystemLetter, slotAt } from "./system-letters";
import { FACE_BYTES, LOAN, O_PARTS, O_SLOT, QUESTION, askLetters, faceTable, glyphCount, loanTable, slotOf, readyFace } from "./text";

// INK: x and y of the quad from the pen on the baseline, width and height, in px (f32); its texels in the sheet: left, top, right, bottom
// (u16); and the sheet that these are of: with another number the letter is not there yet. A letter has four in a row, one for each part of a px.
export const INK = 32, I_TEXELS = 16, I_TURN = 24, PARTS = 4;
const INKS = 1 << 19;
export const inkTable = reserveRegion(INKS * INK);
let inkTop = 1;

// RUN: the letters of a face at one size, all of them in a row from FIRST on: face, size in px, how much larger than it they are drawn (what a
// matrix does to them), sigma in quarters of a texel (0 = in focus), first INK, texels of the tail; then for the painter: which parts of a px are
// told apart, less one, and how many places a px has for the pen, across and down.
const RUN = 48, RUNS = 256, runTable = reserveRegion(RUN * RUNS);
const R_FACE = 0, R_SIZE = 4, R_MORE = 8, R_SIGMA = 12, R_FIRST = 16, R_TAIL = 20;
export const R_PARTS = 24, R_ACROSS = 28, R_DOWN = 32;
let runCount = 0, lastRun = 0, runLetters = 0;
// Letters larger than this are drawn at a part of their size.
const LARGEST = 512, LARGEST_SOFT = 256;
// SHARP: px of the screen in one of here. SIGMA: how far out of focus, in px. Returns where the RUN is; 0: there is no room for another one.
export function inkRun(face: number, size: number, sharp: number, sigma: number): number {
  let more = sharpness(sharp), quarters = 0;
  if (sigma > 0) {
    // Out of focus, a texel for a third of what is spread is enough.
    while (sigma * more >= 3) more /= 2;
    while (size * more > LARGEST_SOFT) more /= 2;
    quarters = Math.round(sigma * more * 4);
  }
  if (quarters === 0) while (size * more > LARGEST) more /= 2;
  // Fonts came after the others (`loadFace`): a RUN needs places for their letters too.
  if (runLetters !== glyphCount * PARTS) { runLetters = glyphCount * PARTS; runCount = 0; }
  if (runCount > 0 && isRun(lastRun, face, size, more, quarters)) return lastRun;
  for (let at = runTable; at < runTable + runCount * RUN; at += RUN) if (isRun(at, face, size, more, quarters)) { lastRun = at; return at; }
  if (runCount === RUNS || inkTop + runLetters > INKS) { sheetFull |= 1; return 0; }
  const at = runTable + runCount * RUN, drawn = size * more, parts = quarters > 0 || drawn > 96 ? 1 : drawn > 24 ? 2 : PARTS;
  mem.writeI32(at, R_FACE, face);
  mem.writeF32(at, R_SIZE, size);
  mem.writeF32(at, R_MORE, more);
  mem.writeI32(at, R_SIGMA, quarters);
  mem.writeI32(at, R_FIRST, inkTop);
  mem.writeI32(at, R_TAIL, Math.ceil(quarters * 0.75));
  mem.writeI32(at, R_PARTS, parts - 1);
  // Nobody sees the px in a letter out of focus: it goes where it is.
  mem.writeF32(at, R_ACROSS, quarters > 0 ? 16 : parts * more);
  mem.writeF32(at, R_DOWN, quarters > 0 ? 16 : more);
  runCount += 1;
  inkTop += runLetters;
  lastRun = at;
  return at;
}
// Nearer than what a letter shows, and than what is lost in four bytes.
const SAME = 1 / 1024;
function isRun(at: number, face: number, size: number, more: number, quarters: number): boolean {
  return mem.readI32(at, R_FACE) === face && Math.abs(mem.readF32(at, R_SIZE) - size) < SAME && Math.abs(mem.readF32(at, R_MORE) - more) < SAME && mem.readI32(at, R_SIGMA) === quarters;
}
// While something grows its letters are drawn again at every quarter of the way to twice the size, and while it shrinks at half of it: what is
// between is stretched by the GPU.
function sharpness(sharp: number): number {
  if (sharp === 1 || (sharp > 0.5 && sharp < 1.09)) return 1;
  return sharp > 1 ? Math.pow(2, Math.round(Math.log2(Math.min(sharp, 64)) * 4) / 4) : Math.pow(2, Math.ceil(Math.log2(Math.max(sharp, 1 / 64))));
}
// The height of the `x` of a face at SIZE (`ex`), from the outline of the letter.
export function letterHeight(face: number, size: number): number {
  readyFace(face);
  const letter = outlineOf(face, 120);
  measureOutline(letter, 1, 0);
  return (-boxTop - 1) * size / outlineUnits;
}
// Where the INK of the first letter of a RUN is.
export function firstInk(run: number): number { return inkTable + mem.readI32(run, R_FIRST) * INK; }

// The first outline of a face, that is read when a letter of it is painted for the first time. One with digits of its own shares the others.
const FACE_OUTLINES = 16;
function outlinesOf(face: number): number {
  const at = faceTable + (face & (TABULAR_FACE - 1)) * FACE_BYTES + FACE_OUTLINES;
  if (mem.readI32(at, 0) === 0) mem.writeI32(at, 0, loadOutlines(fontFaceMetrics(face).outlines));
  return mem.readI32(at, 0);
}
// The outline of a letter as a face shows it: its own, that of who lends it, or the `?`. UNITS: in the font size, of who it came from.
let outlineUnits = 1;
function outlineOf(face: number, g: number): number {
  const metrics = fontFaceMetrics(face), slot = slotOf(face, g);
  outlineUnits = metrics.baseSize;
  if ((face & TABULAR_FACE) !== 0 && g >= 48 && g < 58) return outlinesOf(face) + metrics.advances.length + g - 48;
  if ((metrics.advances[slot] ?? 0) >= 0) return outlinesOf(face) + slot;
  const lender = spareFace(face), theirs = fontFaceMetrics(lender);
  if ((theirs.advances[slot] ?? -1) < 0) return outlinesOf(face) + QUESTION;
  outlineUnits = theirs.baseSize;
  return outlinesOf(lender) + slot;
}

// The sheet: one texture with the letters that were painted so far, of every face. A COPY puts one there: the number of its outline, left and
// top of its box from the pen, width, height, left and top in the sheet, SCALE and SHIFT as `drawOutline` takes them; one out of focus has more, that
// `soften.ts` reads. Other sources: the drawings of the system (`systemMasks`, `systemColors`: left and top are there), and below zero a
// picture (-1 is the first one).
export const COPY = 56, COPIES = 4096, C_SCALE = 48, C_SHIFT = 52;
export const SYSTEM_SOURCE = 1 << 20, COLOR_SOURCE = SYSTEM_SOURCE + 1;
export const copyTable = reserveRegion(COPY * COPIES);
export let copyCount = 0;
export const SHEET_WIDTH = 1024, SHEET_MOST = 4096;
export let sheetHeight = 512;
let shelfX = 1, shelfY = 1, shelfH = 0;
// The sheet of the letters in color, as wide, with four bytes a texel: 0 = there was none so far.
const FIRST_COLORS = 256;
export let colorHeight = 0;
let colorX = 1, colorY = 1, colorH = 0;
// Which one has no room: 1, 2 = that of the colors, or both. CROWDED: one page takes more than half of it.
export let sheetFull = 0;
let crowded = 0;
// Another number for each new sheet, which starts empty even when it is as tall as the one before, and where the last copy went.
export let sheetTurn = 1, placedX = 0, placedY = 0;
// The first INK is of nobody: it has nothing to see in any sheet.
mem.writeI32(inkTable, I_TURN, sheetTurn);
export function clearCopies(): void { copyCount = 0; }
// An empty sheet, for one that is full: what is no longer on the screen is gone. It is twice as tall when one page nearly fills it, or AGAIN: when
// the page did not fit in an empty one. The largest a phone is sure to take is 4096; returns whether there is anything to gain.
export function renewSheet(again: boolean): boolean {
  const grows = again ? sheetFull : sheetFull & crowded, tall = (grows & 1) !== 0 && sheetHeight < SHEET_MOST, colors = (grows & 2) !== 0 && colorHeight < SHEET_MOST;
  if (again && !tall && !colors) return false;
  if (tall) sheetHeight *= 2;
  if (colors) colorHeight *= 2;
  shelfX = 1;
  shelfY = 1;
  shelfH = 0;
  colorX = 1;
  colorY = 1;
  colorH = 0;
  copyCount = 0;
  sheetFull = 0;
  runCount = 0;
  inkTop = 1;
  sheetTurn += 1;
  mem.writeI32(inkTable, I_TURN, sheetTurn);
  return true;
}
// After the first page in a new sheet.
export function measureSheet(): void { crowded = (shelfY + shelfH > sheetHeight / 2 ? 1 : 0) | (colorY + colorH > colorHeight / 2 ? 2 : 0); }

// Finds the box of a letter of RUN and a place for it, one texel away from the others. INK: the one of the letter and of the part of a px where
// the pen is. False: there is no place, the sheet has to be another one.
export function placeGlyph(run: number, ink: number): boolean {
  const at = (ink - firstInk(run)) / INK, part = at % PARTS, parts = mem.readI32(run, R_PARTS) + 1, more = mem.readF32(run, R_MORE), tail = mem.readI32(run, R_TAIL);
  const letter = outlineOf(mem.readI32(run, R_FACE), (at - part) / PARTS), scale = mem.readF32(run, R_SIZE) * more / outlineUnits, shift = part / parts;
  measureOutline(letter, scale, shift);
  if (boxWidth === 0) { mem.writeF32(ink, 8, 0); mem.writeI32(ink, I_TURN, sheetTurn); return true; }
  const wide = boxWidth, tall = boxHeight, across = wide + tail * 2, down = tall + tail * 2;
  if (!placeCopy(letter, boxLeft, boxTop, across, down)) return false;
  const copy = copyTable + (copyCount - 1) * COPY;
  mem.writeF32(copy, C_SCALE, scale);
  mem.writeF32(copy, C_SHIFT, shift);
  if (tail > 0) softenCopy(copy, 1, tail, mem.readI32(run, R_SIGMA) / 4, wide, tall);
  writeInk(ink, (boxLeft - tail - shift) / more, (boxTop - tail) / more, across / more, down / more, across, down);
  return true;
}
function softenCopy(copy: number, step: number, tail: number, sigma: number, wide: number, tall: number): void {
  mem.writeI32(copy, Y_STEP, step);
  mem.writeF32(copy, Y_SIGMA, sigma);
  mem.writeI32(copy, Y_TAIL, tail);
  mem.writeI32(copy, Y_WIDTH, wide);
  mem.writeI32(copy, Y_HEIGHT, tall);
}
// Where the last copy went is where its texels are.
function writeInk(ink: number, x: number, y: number, w: number, h: number, across: number, down: number): void {
  mem.writeF32(ink, 0, x);
  mem.writeF32(ink, 4, y);
  mem.writeF32(ink, 8, w);
  mem.writeF32(ink, 12, h);
  mem.writeU16(ink, I_TEXELS, placedX);
  mem.writeU16(ink, I_TEXELS + 2, placedY);
  mem.writeU16(ink, I_TEXELS + 4, placedX + across);
  mem.writeU16(ink, I_TEXELS + 6, placedY + down);
  mem.writeI32(ink, I_TURN, sheetTurn);
}

// The INKs of a letter of the system in a RUN, that all have the same drawing: one size, that the GPU stretches. SHAPE: a shadow, that has none
// of the colors of the letter. SHADE: the run, whether it is the shape, first INK, the next one of the letter.
const SHADE = 16, SHADES = 1 << 14, shadeTable = reserveRegion(SHADE * SHADES);
let shadeCount = 1, shadesTurn = 0;
function systemInk(slot: number, run: number, shape: boolean): number {
  const own = slotAt(slot), wanted = shape && mem.readI32(own, L_DRAWN) === DRAWN_COLOR ? 1 : 0;
  if (mem.readI32(own, L_TURN) !== sheetTurn) {
    // The first one of this sheet starts the list again too.
    if (shadesTurn !== sheetTurn) { shadesTurn = sheetTurn; shadeCount = 1; }
    mem.writeI32(own, L_TURN, sheetTurn);
    mem.writeI32(own, L_INKS, 0);
  }
  for (let i = mem.readI32(own, L_INKS); i !== 0; i = mem.readI32(shadeTable, i * SHADE + 12)) {
    const shade = shadeTable + i * SHADE;
    if (mem.readI32(shade, 0) === run - runTable && mem.readI32(shade, 4) === wanted) return mem.readI32(shade, 8);
  }
  if (inkTop + PARTS > INKS || shadeCount === SHADES) { sheetFull |= 1; return 0; }
  const first = inkTop;
  if (!placeSystem(own, run, wanted !== 0, inkTable + first * INK)) return 0;
  inkTop += PARTS;
  const shade = shadeTable + shadeCount * SHADE;
  mem.writeI32(shade, 0, run - runTable);
  mem.writeI32(shade, 4, wanted);
  mem.writeI32(shade, 8, first);
  mem.writeI32(shade, 12, mem.readI32(own, L_INKS));
  mem.writeI32(own, L_INKS, shadeCount);
  shadeCount += 1;
  return first;
}
function placeSystem(own: number, run: number, shape: boolean, ink: number): boolean {
  if (mem.readI32(own, L_DRAWN) === DRAWN_NONE) {
    for (let part = 0; part < PARTS; part++) { mem.writeF32(ink, part * INK + 8, 0); mem.writeI32(ink, part * INK + I_TURN, sheetTurn); }
    return true;
  }
  // K: px of here in a texel of the drawing.
  const size = mem.readF32(run, R_SIZE), k = size / SYSTEM_SIZE, sigma = mem.readI32(run, R_SIGMA) / 4 / mem.readF32(run, R_MORE) / k;
  const x = mem.readI32(own, L_X), y = mem.readI32(own, L_Y), w = mem.readI32(own, L_W), h = mem.readI32(own, L_H);
  let step = 1;
  while (sigma / step >= 3) step *= 2;
  const tail = Math.ceil(sigma * 3 / step) * step, across = Math.ceil((w + tail * 2) / step), down = Math.ceil((h + tail * 2) / step);
  if (!(mem.readI32(own, L_DRAWN) === DRAWN_COLOR && !shape ? placeColors(x, y, w, h) : placeCopy(SYSTEM_SOURCE, x, y, across, down))) return false;
  if (sigma > 0) softenCopy(copyTable + (copyCount - 1) * COPY, step, tail / step, sigma / step, w, h);
  for (let part = 0; part < PARTS; part++) writeInk(ink + part * INK, (mem.readI32(own, L_LEFT) - tail) * k, (mem.readI32(own, L_TOP) - tail) * k, across * step * k, down * step * k, across, down);
  return true;
}
// `askLetters` for the painting: each has its INK where its slot was, and where the parts were -1 if it is in color. Whoever paints it writes there
// how far its quad is, and one more. LENT_COLORS: how many loans to look for them in, 0 = none is in color.
export const O_COLOR = O_PARTS;
export let lentColors = 0;
export function forgetColors(): void { lentColors = 0; }
export function lendInks(text: string, from: number, to: number, face: number, run: number, shape: boolean): void {
  const count = askLetters(text, from, to, face);
  lentColors = 0;
  for (let i = 0; i < count; i += 1) {
    const slot = mem.readI32(loanTable, i * LOAN + O_SLOT);
    if (slot !== 0) drawSystemLetter(slot);
    mem.writeI32(loanTable, i * LOAN + O_SLOT, slot === 0 ? 0 : systemInk(slot, run, shape));
    const colored = slot !== 0 && !shape && mem.readI32(slotAt(slot), L_DRAWN) === DRAWN_COLOR;
    mem.writeI32(loanTable, i * LOAN + O_COLOR, colored ? -1 : 0);
    if (colored) lentColors = count;
  }
}

// A place in the sheet for something else that is not a letter of a face.
export function placeCopy(source: number, left: number, top: number, w: number, h: number): boolean {
  if (shelfX + w + 1 > SHEET_WIDTH) { shelfX = 1; shelfY += shelfH + 1; shelfH = 0; }
  if (shelfY + h + 1 > sheetHeight || copyCount === COPIES) { sheetFull |= 1; return false; }
  addCopy(source, left, top, w, h, shelfX, shelfY);
  shelfX += w + 1;
  if (h > shelfH) shelfH = h;
  return true;
}
// The same in the sheet of the colors.
function placeColors(left: number, top: number, w: number, h: number): boolean {
  if (colorHeight === 0) colorHeight = FIRST_COLORS;
  if (colorX + w + 1 > SHEET_WIDTH) { colorX = 1; colorY += colorH + 1; colorH = 0; }
  if (copyCount === COPIES) { sheetFull |= 1; return false; }
  if (colorY + h + 1 > colorHeight) { sheetFull |= 2; return false; }
  addCopy(COLOR_SOURCE, left, top, w, h, colorX, colorY);
  colorX += w + 1;
  if (h > colorH) colorH = h;
  return true;
}
function addCopy(source: number, left: number, top: number, w: number, h: number, x: number, y: number): void {
  const at = copyTable + copyCount * COPY;
  copyCount += 1;
  mem.writeI32(at, 0, source);
  mem.writeI32(at, 4, left);
  mem.writeI32(at, 8, top);
  mem.writeI32(at, 12, w);
  mem.writeI32(at, 16, h);
  mem.writeI32(at, 20, x);
  mem.writeI32(at, 24, y);
  mem.writeI32(at, Y_STEP, 0);
  placedX = x;
  placedY = y;
}
