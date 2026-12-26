// What a COPY puts in the sheet (`ink.ts`), for whoever has the texture: the outline of a letter, a drawing of the system or a picture.
import { mem } from "native:mem";
import { COLOR_SOURCE, C_SCALE, C_SHIFT, SYSTEM_SOURCE } from "./ink";
import { drawOutline } from "./outlines";
import { sheetCovers } from "./pictures";
import { softCopy, Y_HEIGHT, Y_STEP, Y_WIDTH } from "./soften";
import { SYSTEM_WIDTH, systemColors, systemMasks } from "./system-letters";

// How many bytes there are from a row to the next one.
export let texelStride = 0;
// Where its first texel is: one byte each, or four in the sheet of the colors. It stays there until the next one is asked for.
export function sheetTexels(copy: number): number {
  const source = mem.readI32(copy, 0), left = mem.readI32(copy, 4), top = mem.readI32(copy, 8), soft = mem.readI32(copy, Y_STEP) > 0, wide = mem.readI32(copy, 12);
  if (source < 0) { texelStride = wide; return sheetCovers[-1 - source]!.address; }
  if (source === COLOR_SOURCE) { texelStride = SYSTEM_WIDTH * 4; return systemColors + (top * SYSTEM_WIDTH + left) * 4; }
  const own = soft ? mem.readI32(copy, Y_WIDTH) : wide, system = source === SYSTEM_SOURCE;
  const from = system ? systemMasks + top * SYSTEM_WIDTH + left : drawOutline(source, mem.readF32(copy, C_SCALE), mem.readF32(copy, C_SHIFT), left, top, own, soft ? mem.readI32(copy, Y_HEIGHT) : mem.readI32(copy, 16));
  texelStride = system ? SYSTEM_WIDTH : own;
  if (!soft) return from;
  const cells = softCopy(copy, from, texelStride);
  texelStride = wide;
  return cells;
}
