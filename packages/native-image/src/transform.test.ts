import { describe, expect, test } from "bun:test";
import { crop, resize, type Image } from "./index.ts";

function noise(width: number, height: number, isOpaque: boolean): Image {
  let seed = 5;
  const pixels = Uint8Array.from({ length: width * height * 4 }, (_, i) => isOpaque && i % 4 === 3 ? 255 : (seed = (seed * 48271) % 2147483647) & 255);
  return { width, height, pixels };
}

/** The same resampling in floating point: the share of each source sample, premultiplied. */
function naive(image: Image, width: number, height: number): Uint8Array {
  const shares = (from: number, to: number, i: number): [number, number][] => {
    if (to <= from) {
      const start = i * from / to, end = (i + 1) * from / to;
      return Array.from({ length: from }, (_, j): [number, number] => [j, Math.max(0, Math.min(end, j + 1) - Math.max(start, j)) / (end - start)]).filter(([, w]) => w > 1e-12);
    }
    const at = Math.max(0, Math.min(from - 1, (i + 0.5) * from / to - 0.5)), j = Math.floor(at);
    return [[j, 1 - (at - j)], [Math.min(from - 1, j + 1), at - j]];
  };
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sums = [0, 0, 0, 0];
      for (const [row, a] of shares(image.height, height, y)) {
        for (const [column, b] of shares(image.width, width, x)) {
          const at = (row * image.width + column) * 4, alpha = image.pixels[at + 3]! * a * b;
          for (let c = 0; c < 3; c++) sums[c]! += image.pixels[at + c]! * alpha;
          sums[3]! += alpha;
        }
      }
      if (sums[3]! > 0) out.set([...sums.slice(0, 3).map((v) => Math.round(v / sums[3]!)), Math.round(sums[3]!)], (y * width + x) * 4);
    }
  }
  return out;
}

describe("resize", () => {
  test.each([[12, 8, 6, 4], [13, 9, 5, 4], [5, 4, 13, 11], [7, 30, 20, 7], [1, 1, 3, 3], [9, 9, 1, 1], [8, 8, 8, 8]])(
    "%dx%d to %dx%d is the area average or bilinear", (width, height, toWidth, toHeight) => {
      for (const isOpaque of [true, false]) {
        const image = noise(width, height, isOpaque), result = resize(image, toWidth, toHeight);
        expect([result.width, result.height]).toEqual([toWidth, toHeight]);
        const expected = naive(image, toWidth, toHeight);
        // One level for the rounding of exact halves in floating point.
        for (let i = 0; i < expected.length; i++) expect(Math.abs(result.pixels[i]! - expected[i]!)).toBeLessThanOrEqual(1);
      }
    });

  test("the same size is the same picture, and a transparent pixel gives no colour", () => {
    const image = noise(6, 5, true);
    expect(resize(image, 6, 5).pixels).toEqual(image.pixels);
    const half = resize({ width: 2, height: 1, pixels: Uint8Array.from([255, 0, 0, 0, 0, 0, 200, 255]) }, 1, 1);
    expect([...half.pixels]).toEqual([0, 0, 200, 128]);
  });

  test("refuses a size that is not one", () => {
    for (const [width, height] of [[0, 1], [1.5, 1], [1 << 20, 1 << 20]] as const) expect(() => resize(noise(2, 2, true), width, height)).toThrow("native-image:");
  });
});

describe("crop", () => {
  test("copies the rectangle", () => {
    const image = noise(10, 7, false), part = crop(image, 3, 2, 5, 4);
    for (let y = 0; y < 4; y++) expect(part.pixels.subarray(y * 20, y * 20 + 20)).toEqual(image.pixels.subarray(((y + 2) * 10 + 3) * 4, ((y + 2) * 10 + 8) * 4));
  });

  test("refuses a rectangle outside the image", () => {
    for (const [x, y, w, h] of [[-1, 0, 2, 2], [9, 0, 2, 2], [0, 6, 1, 2], [0, 0, 0, 1], [0.5, 0, 1, 1]] as const) {
      expect(() => crop(noise(10, 7, true), x, y, w, h)).toThrow("native-image:");
    }
  });
});
