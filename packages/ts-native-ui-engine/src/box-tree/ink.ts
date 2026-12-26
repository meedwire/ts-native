// The glyphs of each face as quads, in fractions of the font size. The index is that of the advances in text.ts.
import { mem } from "native:mem";
import { appFaceBake } from "../text/app-fonts";
import { TABULAR_FACE, spareFace } from "../text/faces";
import { reserveRegion } from "./memory";
import { Y_HEIGHT, Y_SIGMA, Y_STEP, Y_TAIL, Y_WIDTH } from "./soften";
import { FONT_EXTRA_POINTS } from "../text/translit";
import { L_INK, L_SHADES, SYSTEM_SIZE, drawSystemLetter, drawnColored, drawnH, drawnLeft, drawnTop, drawnW, drawnX, drawnY, slotAt } from "./system-letters";
import { FACE_BYTES, LOAN, O_PARTS, O_SLOT, PLAIN_GLYPHS, askLetters, extraCount, faceTable, loanTable, newFaces } from "./text";

// INK: x, y from the pen on the baseline, width, height (f32); the texels in the sheet: left, top, right, bottom (u16), 0 = not there
// yet; the texels in the atlas of the face. LENT, in the left of these: in the atlas of `spareFace`. SYSTEM: in the drawings of the system,
// COLORED: and with colors of its own.
export const INK = 32;
export const I_TEXELS = 16, I_SOURCE = 24;
const LENT = 32768, SYSTEM = 16384, COLORED = 49152, OWN_LEFT = 16383;
const INKS = 1 << 17;
export const inkTable = reserveRegion(INKS * INK);
// The drawings of the system (`systemMasks`), as the source of a copy: a number that no face has. COLOR_SOURCE: `systemColors`, to the sheet in color.
export const SYSTEM_SOURCE = 1 << 20, COLOR_SOURCE = SYSTEM_SOURCE + 1;
// In the record of the face.
export const FACE_INK = 16, FACE_TEXELS = 20;
let inkTop = 1;

export interface GlyphAtlas { baseSizePx: number; atlasWidth: number; atlasHeight: number; glyphs: number[] }
const inkAtlases: (GlyphAtlas | undefined)[] = [];
// Whoever has the bitmaps names the atlas of each face; those of the app come with their own.
export function setAtlas(face: number, atlas: GlyphAtlas): void {
  while (inkAtlases.length <= face) inkAtlases.push(undefined);
  inkAtlases[face] = atlas;
  // A face that was painted before its bitmaps came has another turn.
  const record = faceTable + face * FACE_BYTES;
  if (mem.readI32(record, 12) !== 0 && mem.readI32(record, FACE_INK) === 0 && newFaces.indexOf(face) < 0) newFaces.push(face);
}
export function atlasOf(face: number): GlyphAtlas | undefined { return inkAtlases[face] ?? appFaceBake(face); }

export function readyInks(): void {
  for (const face of newFaces.splice(0)) readyInk(face);
}
// After the first style that names the face. Returns whether there is something to paint.
export function readyInk(face: number): boolean {
  const record = faceTable + face * FACE_BYTES;
  if (mem.readI32(record, FACE_INK) !== 0) return true;
  const atlas = atlasOf(face & (TABULAR_FACE - 1));
  if (atlas === undefined) return false;
  const glyphs = atlas.glyphs, from = placesOf(atlas), first = inkTop, spare = atlasOf(spareFace(face)), lent = spare === undefined || spare === atlas ? [] : placesOf(spare);
  if (face >= TABULAR_FACE) for (let d = 0; d < 10; d++) from[48 + d] = glyphs.length - 100 + d * 10;
  const missing = from[63]!;
  for (let g = 0; g < PLAIN_GLYPHS + extraCount; g++) {
    const own = from[g]!, theirs = own < 0 ? lent[g] ?? -1 : -1, at = inkTable + inkTop * INK;
    inkTop += 1;
    if (theirs >= 0 && spare !== undefined) writeInk(at, spare, theirs, LENT);
    else if (own >= 0 || missing >= 0) writeInk(at, atlas, own < 0 ? missing : own, 0);
  }
  mem.writeI32(record, FACE_INK, first);
  mem.writeF32(record, FACE_TEXELS, atlas.baseSizePx);
  return true;
}
// Where the row of each letter is in the table of an atlas, -1 = it does not have it.
function placesOf(atlas: GlyphAtlas): number[] {
  const glyphs = atlas.glyphs, from: number[] = [];
  for (let g = 0; g < PLAIN_GLYPHS + extraCount; g++) from.push(-1);
  for (let i = 0; i + 9 < glyphs.length; i += 10) {
    const point = glyphs[i]!, extra = FONT_EXTRA_POINTS.indexOf(point), slot = point < PLAIN_GLYPHS ? point : extra < 0 ? -1 : PLAIN_GLYPHS + extra;
    if (slot >= 0) from[slot] = i;
  }
  return from;
}
function writeInk(at: number, atlas: GlyphAtlas, i: number, mark: number): void {
  const glyphs = atlas.glyphs, w = atlas.atlasWidth, h = atlas.atlasHeight, l = Math.round(glyphs[i + 1]! * w), t = Math.round(glyphs[i + 2]! * h), r = Math.round(glyphs[i + 3]! * w), b = Math.round(glyphs[i + 4]! * h);
  if (r <= l || b <= t) return;
  // The ink ends right at the edge, so without the empty texel around it the soft side of the edge would be cut off.
  const pl = l > 0 ? 1 : 0, pt = t > 0 ? 1 : 0, pr = r < w ? 1 : 0, pb = b < h ? 1 : 0;
  mem.writeF32(at, 0, (glyphs[i + 5]! - pl) / atlas.baseSizePx);
  mem.writeF32(at, 4, (glyphs[i + 6]! - pt) / atlas.baseSizePx);
  mem.writeF32(at, 8, (glyphs[i + 7]! + pl + pr) / atlas.baseSizePx);
  mem.writeF32(at, 12, (glyphs[i + 8]! + pt + pb) / atlas.baseSizePx);
  mem.writeU16(at, I_SOURCE, l - pl + mark);
  mem.writeU16(at, I_SOURCE + 2, t - pt);
  mem.writeU16(at, I_SOURCE + 4, r + pr);
  mem.writeU16(at, I_SOURCE + 6, b + pb);
}

// The glyphs of a face out of focus, for the shadows of the text: a run of INK of their own, whose place in the sheet has the glyph and the
// tail around it, in cells of STEP texels each. SOFT: face, sigma in quarters of a texel, first INK, step, the tail in texels.
const SOFT = 20, SOFTS = 64;
const softTable = reserveRegion(SOFT * SOFTS);
let softCount = 0;
// SIGMA: in font sizes. Returns a number for `placeGlyph`, 0 = in focus. With no room for one more, the closest there is.
export function softFace(face: number, sigma: number): number {
  const record = faceTable + face * FACE_BYTES, wanted = Math.round(sigma * mem.readF32(record, FACE_TEXELS) * 4), plain = mem.readI32(record, FACE_INK);
  if (wanted < 1 || plain === 0) return 0;
  let near = 0, apart = 1e9;
  for (let i = 0; i < softCount; i++) {
    const at = softTable + i * SOFT, far = Math.abs(mem.readI32(at, 4) - wanted);
    if (mem.readI32(at, 0) === face && far < apart) { near = i + 1; apart = far; }
  }
  if (apart === 0 || softCount === SOFTS) return near;
  const at = softTable + softCount * SOFT, first = inkTop, base = mem.readF32(record, FACE_TEXELS);
  let step = 1;
  while (wanted / 4 / step >= 3) step *= 2;
  const tail = Math.ceil(wanted * 0.75 / step) * step;
  mem.writeI32(at, 0, face); mem.writeI32(at, 4, wanted); mem.writeI32(at, 8, first); mem.writeI32(at, 12, step); mem.writeI32(at, 16, tail);
  softCount += 1;
  const lender = atlasOf(spareFace(face))?.baseSizePx ?? base;
  for (let g = 0; g < PLAIN_GLYPHS + extraCount; g++) {
    const from = inkTable + (plain + g) * INK;
    blurInk(from, inkTable + inkTop * INK, step, tail, mem.readU16(from, I_SOURCE) >= LENT ? lender : base);
    inkTop += 1;
  }
  return softCount;
}
function blurInk(from: number, to: number, step: number, tail: number, texels: number): void {
  const w = mem.readU16(from, I_SOURCE + 4) - (mem.readU16(from, I_SOURCE) & OWN_LEFT), h = mem.readU16(from, I_SOURCE + 6) - mem.readU16(from, I_SOURCE + 2);
  if (w <= 0) return;
  mem.writeF32(to, 0, mem.readF32(from, 0) - tail / texels);
  mem.writeF32(to, 4, mem.readF32(from, 4) - tail / texels);
  mem.writeF32(to, 8, Math.ceil((w + tail * 2) / step) * step / texels);
  mem.writeF32(to, 12, Math.ceil((h + tail * 2) / step) * step / texels);
  mem.copy(to + I_SOURCE, from + I_SOURCE, 8);
}

// The INK of a letter of the system (`systemLetter`), made the first time that it is painted; for a shadow out of focus, SOFT says which.
// SHAPE_ONLY: a shadow in focus, that has none of the colors of the letter.
// SHADE: soft, INK, the next one of the letter.
export const SHAPE_ONLY = -1;
const SHADE = 12, SHADES = 1 << 14, shadeTable = reserveRegion(SHADE * SHADES);
let shadeCount = 1;
function systemInk(slot: number, soft: number): number {
  const own = slotAt(slot);
  let plain = mem.readI32(own, L_INK);
  if (plain === 0) {
    if (inkTop === INKS) return 0;
    plain = inkTop;
    inkTop += 1;
    mem.writeI32(own, L_INK, plain);
    if (drawSystemLetter(slot)) {
      const at = inkTable + plain * INK;
      mem.writeF32(at, 0, drawnLeft / SYSTEM_SIZE);
      mem.writeF32(at, 4, drawnTop / SYSTEM_SIZE);
      mem.writeF32(at, 8, drawnW / SYSTEM_SIZE);
      mem.writeF32(at, 12, drawnH / SYSTEM_SIZE);
      mem.writeU16(at, I_SOURCE, drawnX + (drawnColored ? COLORED : SYSTEM));
      mem.writeU16(at, I_SOURCE + 2, drawnY);
      mem.writeU16(at, I_SOURCE + 4, drawnX + drawnW);
      mem.writeU16(at, I_SOURCE + 6, drawnY + drawnH);
    }
  }
  if (soft === 0 || (soft < 0 && !isColored(plain))) return plain;
  for (let i = mem.readI32(own, L_SHADES); i !== 0; i = mem.readI32(shadeTable, i * SHADE + 8)) {
    if (mem.readI32(shadeTable, i * SHADE) === soft) return mem.readI32(shadeTable, i * SHADE + 4);
  }
  if (inkTop === INKS || shadeCount === SHADES) return 0;
  const shade = shadeTable + shadeCount * SHADE, how = softTable + (soft - 1) * SOFT, to = inkTop;
  blurInk(inkTable + plain * INK, inkTable + to * INK, soft < 0 ? 1 : mem.readI32(how, 12), soft < 0 ? 0 : mem.readI32(how, 16), SYSTEM_SIZE);
  mem.writeI32(shade, 0, soft);
  mem.writeI32(shade, 4, to);
  mem.writeI32(shade, 8, mem.readI32(own, L_SHADES));
  mem.writeI32(own, L_SHADES, shadeCount);
  shadeCount += 1;
  inkTop += 1;
  return to;
}
function isColored(ink: number): boolean { return mem.readU16(inkTable + ink * INK, I_SOURCE) >= COLORED; }
// `askLetters` for the painting: each has its INK where its slot was, and where the parts were -1 if it is in color. Whoever paints it writes there
// how far its quad is, and one more. LENT_COLORS: how many loans to look for them in, 0 = none is in color.
export const O_COLOR = O_PARTS;
export let lentColors = 0;
export function forgetColors(): void { lentColors = 0; }
export function lendInks(text: string, from: number, to: number, face: number, soft: number): void {
  const count = askLetters(text, from, to, face);
  lentColors = 0;
  for (let i = 0; i < count; i += 1) {
    const slot = mem.readI32(loanTable, i * LOAN + O_SLOT), ink = slot === 0 ? 0 : systemInk(slot, soft);
    mem.writeI32(loanTable, i * LOAN + O_SLOT, ink);
    const colored = soft === 0 && isColored(ink);
    mem.writeI32(loanTable, i * LOAN + O_COLOR, colored ? -1 : 0);
    if (colored) lentColors = count;
  }
}
// The first INK of a face, or of one out of focus.
export function firstInk(face: number, soft: number): number { return soft > 0 ? mem.readI32(softTable, (soft - 1) * SOFT + 8) : mem.readI32(faceTable, face * FACE_BYTES + FACE_INK); }

// The sheet: one texture with the glyphs that were painted so far, of every face. The atlases stay where they are, and only the pages of
// the glyphs in use are ever read. A COPY takes one glyph there: face, left and top in the atlas, width, height, left and top in the sheet. One
// out of focus has more, that `soften.ts` reads.
export const COPY = 48, COPIES = 4096;
export const copyTable = reserveRegion(COPY * COPIES);
export let copyCount = 0;
export const SHEET_WIDTH = 1024, SHEET_MOST = 4096;
export let sheetHeight = 512;
let shelfX = 1, shelfY = 1, shelfH = 0;
// The sheet of the letters in color, as wide, with four bytes a texel: 0 = there was none so far.
const FIRST_COLORS = 256;
export let colorHeight = 0;
let colorX = 1, colorY = 1, colorH = 0;
// Which one has no room: 1, 2 = that of the colors, or both.
export let sheetFull = 0;
// Another number for each new sheet, which starts empty even when it is as tall as the one before, and where the last copy went.
export let sheetTurn = 1, placedX = 0, placedY = 0;
export function clearCopies(): void { copyCount = 0; }
// Whether growing would give no more room.
export function isSheetLargest(): boolean { return (sheetFull === 2 || sheetHeight === SHEET_MOST) && (sheetFull === 1 || colorHeight === SHEET_MOST); }
// All the glyphs in a sheet twice as tall. The largest a phone is sure to take is 4096.
export function growSheet(): void {
  if (sheetFull !== 2 && sheetHeight < SHEET_MOST) sheetHeight *= 2;
  if ((sheetFull & 2) !== 0 && colorHeight < SHEET_MOST) colorHeight *= 2;
  for (let i = 0; i < inkTop; i++) mem.writeF64(inkTable, i * INK + I_TEXELS, 0);
  shelfX = 1;
  shelfY = 1;
  shelfH = 0;
  colorX = 1;
  colorY = 1;
  colorH = 0;
  copyCount = 0;
  sheetFull = 0;
  sheetTurn += 1;
}
// Finds a place for a glyph, one texel away from the others. False: there is none, the sheet has to grow.
export function placeGlyph(face: number, ink: number, soft: number): boolean {
  const from = mem.readU16(ink, I_SOURCE), lent = from >= LENT && from < COLORED, drawn = from >= SYSTEM && !lent, colored = from >= COLORED && soft === 0, left = from & OWN_LEFT, top = mem.readU16(ink, I_SOURCE + 2), w = mem.readU16(ink, I_SOURCE + 4) - left, h = mem.readU16(ink, I_SOURCE + 6) - top;
  const how = softTable + (soft - 1) * SOFT, step = soft > 0 ? mem.readI32(how, 12) : 1, tail = soft > 0 ? mem.readI32(how, 16) : 0;
  const across = Math.ceil((w + tail * 2) / step), down = Math.ceil((h + tail * 2) / step);
  if (!(colored ? placeColors(left, top, w, h) : placeCopy(lent ? spareFace(face) : drawn ? SYSTEM_SOURCE : face & (TABULAR_FACE - 1), left, top, across, down))) return false;
  if (soft > 0) {
    const at = copyTable + (copyCount - 1) * COPY;
    mem.writeI32(at, Y_STEP, step);
    // The same blur in the texels of who lends it.
    const lender = lent ? atlasOf(spareFace(face))?.baseSizePx ?? 1 : SYSTEM_SIZE, scale = lent || drawn ? lender / mem.readF32(faceTable, face * FACE_BYTES + FACE_TEXELS) : 1;
    mem.writeF32(at, Y_SIGMA, mem.readI32(how, 4) / 4 / step * scale);
    mem.writeI32(at, Y_TAIL, tail / step);
    mem.writeI32(at, Y_WIDTH, w);
    mem.writeI32(at, Y_HEIGHT, h);
  }
  mem.writeU16(ink, I_TEXELS, placedX);
  mem.writeU16(ink, I_TEXELS + 2, placedY);
  mem.writeU16(ink, I_TEXELS + 4, placedX + across);
  mem.writeU16(ink, I_TEXELS + 6, placedY + down);
  return true;
}
// The same for a part of any bitmap: a face, the drawings of the system, or below zero a picture (-1 is the first one).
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
