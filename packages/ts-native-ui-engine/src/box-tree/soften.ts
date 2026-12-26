// A glyph out of focus, for the shadows of the text. Whoever fills the sheet makes it from the bitmap of the face.
import { mem } from "native:mem";
import { reserveRegion } from "./memory";

// In a COPY: texels in a cell, 0 = a plain one; sigma in cells (f32), the tail in cells, width and height in the bitmap.
export const Y_STEP = 28, Y_SIGMA = 32, Y_TAIL = 36, Y_WIDTH = 40, Y_HEIGHT = 44;

// Makes a glyph out of focus, one byte a cell: the mean of each cell, and a gaussian across and then along. FROM: the first texel of the glyph
// in the bitmap of its face, STRIDE: a row of it. Returns where it is, until the next one.
const CELLS = 1 << 18;
let softCells = 0;
export function softCopy(copy: number, from: number, stride: number): number {
  if (softCells === 0) softCells = reserveRegion(CELLS * 9);
  const step = mem.readI32(copy, Y_STEP), tail = mem.readI32(copy, Y_TAIL), across = mem.readI32(copy, 12), down = mem.readI32(copy, 16), w = mem.readI32(copy, Y_WIDTH), h = mem.readI32(copy, Y_HEIGHT);
  const cells = softCells, half = softCells + CELLS * 4, out = softCells + CELLS * 8, count = across * down;
  if (count > CELLS) return out;
  mem.fill(cells, 0, count * 4);
  for (let y = 0; y < h; y++) {
    const row = cells + (tail + Math.floor(y / step)) * across * 4, line = from + y * stride;
    for (let x = 0; x < w; x++) {
      const at = row + (tail + Math.floor(x / step)) * 4;
      mem.writeF32(at, 0, mem.readF32(at, 0) + mem.readU8(line, x));
    }
  }
  // What the cells and the smooth reading of the sheet already blur is not blurred again.
  const sigma = mem.readF32(copy, Y_SIGMA), rest = sigma * sigma - 0.25, spread = rest > 0.04 ? rest : 0.04, reach = Math.ceil(Math.sqrt(spread) * 3);
  let total = 0;
  for (let k = -reach; k <= reach; k++) total += Math.exp(-k * k / (2 * spread));
  mem.fill(half, 0, count * 4);
  for (let k = -reach; k <= reach; k++) {
    const part = Math.exp(-k * k / (2 * spread)) / (total * step * step), first = k < 0 ? -k : 0, end = k > 0 ? across - k : across;
    for (let y = 0; y < down; y++) for (let x = first; x < end; x++) {
      const at = (y * across + x) * 4;
      mem.writeF32(half, at, mem.readF32(half, at) + mem.readF32(cells, at + k * 4) * part);
    }
  }
  mem.fill(cells, 0, count * 4);
  for (let k = -reach; k <= reach; k++) {
    const part = Math.exp(-k * k / (2 * spread)) / total, first = k < 0 ? -k : 0, end = k > 0 ? down - k : down;
    for (let y = first; y < end; y++) for (let x = 0; x < across; x++) {
      const at = (y * across + x) * 4;
      mem.writeF32(cells, at, mem.readF32(cells, at) + mem.readF32(half, at + k * across * 4) * part);
    }
  }
  for (let i = 0; i < count; i++) {
    const v = Math.round(mem.readF32(cells, i * 4));
    mem.writeU8(out, i, v > 255 ? 255 : v);
  }
  return out;
}
