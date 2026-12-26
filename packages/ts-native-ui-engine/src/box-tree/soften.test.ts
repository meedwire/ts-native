import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { reserveRegion } from "./memory";
import { Y_HEIGHT, Y_SIGMA, Y_STEP, Y_TAIL, Y_WIDTH, softCopy } from "./soften";

test("a glyph out of focus keeps its ink, around the same point", () => {
  const w = 16, h = 24, step = 2, tail = 9, across = w / step + 2 * tail, down = h / step + 2 * tail, copy = reserveRegion(64), bitmap = reserveRegion(w * h);
  mem.fill(bitmap, 255, w * h);
  mem.writeI32(copy, 12, across); mem.writeI32(copy, 16, down); mem.writeI32(copy, Y_STEP, step); mem.writeF32(copy, Y_SIGMA, 3);
  mem.writeI32(copy, Y_TAIL, tail); mem.writeI32(copy, Y_WIDTH, w); mem.writeI32(copy, Y_HEIGHT, h);
  const out = softCopy(copy, bitmap, w);
  let sum = 0;
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    const v = mem.readU8(out, y * across + x);
    sum += v;
    expect(Math.abs(v - mem.readU8(out, (down - 1 - y) * across + across - 1 - x))).toBeLessThanOrEqual(1);
  }
  expect(Math.abs(sum / (255 * (w / step) * (h / step)) - 1)).toBeLessThan(0.02);
  expect(mem.readU8(out, (down / 2) * across + across / 2)).toBeLessThan(250);
  expect(mem.readU8(out, 0)).toBe(0);
});
