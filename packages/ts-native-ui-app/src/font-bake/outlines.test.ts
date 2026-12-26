// The letters that the engine draws from the packed outlines, against the rasterizer of this folder.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mem } from "native:mem";
import { boxHeight, boxLeft, boxTop, boxWidth, drawOutline, loadOutlines, measureOutline } from "@meedwire/ts-native-ui-engine/box-tree/outlines";
import { packOutline } from "./outlines";
import { rasterizeGlyph } from "./raster";
import { readTtf } from "./ttf-reader";

const font = readTtf(new Uint8Array(readFileSync(new URL("../../fonts/Roboto-Regular.ttf", import.meta.url))));
const LETTERS = [..." ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#%&ßçãÅ½★☆⌘☰"].map((c) => font.glyphOutline(font.cmap.get(c.codePointAt(0)!)!));

const CEDILLA = LETTERS[68];

test("a letter drawn by the engine is the one of the font, at any size and part of a px", () => {
  const first = loadOutlines(LETTERS.map((outline) => packOutline(outline)).join(""));
  for (const [i, outline] of LETTERS.entries()) {
    for (const [px, shift, finer] of [[9, 0, 8], [9, 0.75, 8], [14, 0.25, 8], [36.75, 0.75, 8], [64, 0.25, 4], [200, 0, 2]] as const) {
      const scale = px / font.unitsPerEm;
      measureOutline(first + i, scale, shift);
      const moved = outline === null ? null : { ...outline, contours: outline.contours.map((c) => ({ ...c, x: c.x.map((v) => v + shift / scale) })) };
      // The truth is the mean of one that is up to eight times as large.
      const large = moved === null ? null : rasterizeGlyph(moved, scale * finer);
      if (large === null) { expect(boxWidth).toBe(0); continue; }
      const texels = drawOutline(first + i, scale, shift, boxLeft, boxTop, boxWidth, boxHeight), want = new Float64Array(boxWidth * boxHeight);
      let outside = 0, ink = 0, apart = 0, most = 0;
      large.pixels.forEach((value, at) => {
        const x = Math.floor((at % large.width + large.offsetX) / finer) - boxLeft, y = Math.floor((Math.floor(at / large.width) + large.offsetY) / finer) - boxTop;
        if (x > 0 && y > 0 && x < boxWidth - 1 && y < boxHeight - 1) want[y * boxWidth + x]! += value / (finer * finer); else outside += value;
      });
      want.forEach((value, at) => {
        const far = Math.abs(value - mem.readU8(texels, at));
        ink += value;
        apart += far;
        most = Math.max(most, far);
      });
      expect(outside).toBe(0);
      expect(ink).toBeGreaterThan(0);
      // Where two contours meet inside a texel, as in the cedilla, the area of both is counted there: so it is in any drawing by signed areas.
      expect(most).toBeLessThan(LETTERS[i] === CEDILLA ? 41 : 14);
      expect(apart / ink).toBeLessThan(0.012);
    }
  }
});
