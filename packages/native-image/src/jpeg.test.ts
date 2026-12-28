import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeImage, encodeJpeg, type Image } from "./index.ts";

// The oracles are libjpeg's own programs (cjpeg writes the cases, djpeg says what their pixels are: the decoder does the
// same integer IDCT, upsampling and colour conversion, so the difference allowed is zero) and macOS's sips (ImageIO,
// another implementation, so a tolerance).
const cjpeg = Bun.which("cjpeg"), djpeg = Bun.which("djpeg"), sips = Bun.which("sips");
let folder = "";
beforeAll(() => { folder = mkdtempSync(join(tmpdir(), "native-image-")); });
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });

/** Smooth ramps with some edges, or noise, which fills every coefficient. */
function picture(width: number, height: number, isNoise: boolean): Image {
  const pixels = new Uint8Array(width * height * 4);
  let seed = 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const noise = (seed = (seed * 48271) % 2147483647) & 255;
      const value = isNoise
        ? [noise, (noise * 7) & 255, (noise >> 1) + (x & 63)]
        : [(x * 255 / width) | 0, (y * 255 / height) | 0, ((x >> 3) + (y >> 3)) % 2 === 0 ? 220 : 40];
      pixels.set([...value.map((v) => v & 255), 255], (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

function ppm(image: Image): Buffer {
  const rgb = Buffer.alloc(image.width * image.height * 3);
  for (let i = 0; i < image.width * image.height; i++) rgb.set(image.pixels.subarray(i * 4, i * 4 + 3), i * 3);
  return Buffer.concat([Buffer.from(`P6\n${image.width} ${image.height}\n255\n`), rgb]);
}

/** The RGB of what djpeg reads, three bytes a pixel. */
function reference(file: Uint8Array, width: number, height: number): Uint8Array {
  writeFileSync(join(folder, "d.jpg"), file);
  const out = execFileSync(djpeg!, ["-pnm", join(folder, "d.jpg")], { maxBuffer: 1 << 28 });
  const channels = out[1] === 53 ? 1 : 3, data = out.subarray(out.length - width * height * channels);
  return channels === 3 ? data : Uint8Array.from({ length: width * height * 3 }, (_, i) => data[(i / 3) | 0]!);
}

function differences(image: Image, rgb: Uint8Array): { worst: number; mean: number } {
  let worst = 0, sum = 0;
  for (let i = 0; i < image.width * image.height; i++) {
    for (let c = 0; c < 3; c++) {
      const difference = Math.abs(image.pixels[i * 4 + c]! - rgb[i * 3 + c]!);
      worst = Math.max(worst, difference);
      sum += difference;
    }
  }
  return { worst, mean: sum / (image.width * image.height * 3) };
}

function compress(image: Image, options: string[]): Uint8Array {
  writeFileSync(join(folder, "in.ppm"), ppm(image));
  execFileSync(cjpeg!, [...options, "-outfile", join(folder, "c.jpg"), join(folder, "in.ppm")], { stdio: "pipe" });
  return new Uint8Array(readFileSync(join(folder, "c.jpg")));
}

const SAMPLINGS = [["-sample", "1x1"], ["-sample", "2x1"], ["-sample", "2x2"], ["-sample", "1x2"], ["-sample", "4x1"], ["-grayscale"]];
const KINDS = [[], ["-progressive"], ["-restart", "1B"], ["-progressive", "-restart", "2"], ["-optimize", "-quality", "100"], ["-quality", "5"]];
const SIZES: [number, number][] = [[1, 1], [2, 3], [4, 4], [5, 5], [7, 9], [16, 16], [17, 33], [63, 41]];

describe("JPEG decoding", () => {
  test.skipIf(cjpeg === null || djpeg === null)("same pixels as djpeg in every sampling, mode and size (skipped without libjpeg-turbo)", () => {
    let cases = 0;
    for (const [width, height] of SIZES) {
      for (const isNoise of [false, true]) {
        const source = picture(width, height, isNoise);
        for (const sampling of SAMPLINGS) {
          for (const kind of KINDS) {
            const file = compress(source, [...sampling, ...kind]);
            const image = decodeImage(file);
            expect([image.width, image.height]).toEqual([width, height]);
            expect({ width, height, sampling, kind, worst: differences(image, reference(file, width, height)).worst }).toEqual({ width, height, sampling, kind, worst: 0 });
            expect(image.pixels[3]).toBe(255);
            cases += 1;
          }
        }
      }
    }
    expect(cases).toBe(576);
  }, 60_000);

  test.skipIf(cjpeg === null || djpeg === null)("three scans, one per component, and RGB stored as such", () => {
    writeFileSync(join(folder, "scans.txt"), "0;\n1;\n2;\n");
    for (const options of [["-scans", join(folder, "scans.txt")], ["-rgb"]]) {
      const file = compress(picture(45, 27, true), options);
      expect(differences(decodeImage(file), reference(file, 45, 27)).worst).toBe(0);
    }
  });

  test.skipIf(sips === null)("close to what ImageIO reads (skipped without sips)", () => {
    for (const quality of [50, 95]) {
      const file = encodeJpeg(picture(120, 88, false), quality);
      writeFileSync(join(folder, "s.jpg"), file);
      execFileSync(sips!, ["-s", "format", "png", join(folder, "s.jpg"), "--out", join(folder, "s.png")], { stdio: "ignore" });
      const theirs = decodeImage(new Uint8Array(readFileSync(join(folder, "s.png")))), ours = decodeImage(file);
      let sum = 0;
      for (let i = 0; i < ours.pixels.length; i++) sum += Math.abs(ours.pixels[i]! - theirs.pixels[i]!);
      // Another IDCT and upsampling, and sips converts through a colour profile.
      expect(sum / ours.pixels.length).toBeLessThan(3);
    }
  });
});

/** An APP1 with only the orientation, right after the start of the file. */
function withOrientation(file: Uint8Array, orientation: number, isLittle: boolean): Uint8Array {
  const tiff = isLittle
    ? [73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]
    : [77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const data = [69, 120, 105, 102, 0, 0, ...tiff];
  return Uint8Array.from([255, 216, 255, 0xe1, 0, data.length + 2, ...data, ...file.subarray(2)]);
}

describe("EXIF orientation", () => {
  const file = encodeJpeg(picture(24, 16, false), 95);
  const stored = decodeImage(file);
  // Where the pixel (x, y) of the upright image was stored, by orientation (EXIF 2.32, 4.6.4).
  const from: Record<number, (x: number, y: number) => [number, number]> = {
    1: (x, y) => [x, y], 2: (x, y) => [23 - x, y], 3: (x, y) => [23 - x, 15 - y], 4: (x, y) => [x, 15 - y],
    5: (x, y) => [y, x], 6: (x, y) => [y, 15 - x], 7: (x, y) => [23 - y, 15 - x], 8: (x, y) => [23 - y, x],
  };

  test.each([1, 2, 3, 4, 5, 6, 7, 8])("orientation %d is applied, in both byte orders", (orientation) => {
    for (const isLittle of [true, false]) {
      const turned = decodeImage(withOrientation(file, orientation, isLittle));
      expect([turned.width, turned.height]).toEqual(orientation >= 5 ? [16, 24] : [24, 16]);
      for (let y = 0; y < turned.height; y++) {
        for (let x = 0; x < turned.width; x++) {
          const [a, b] = from[orientation]!(x, y);
          expect(turned.pixels.subarray((y * turned.width + x) * 4, (y * turned.width + x) * 4 + 4))
            .toEqual(stored.pixels.subarray((b * 24 + a) * 4, (b * 24 + a) * 4 + 4));
        }
      }
    }
  });

  test("applyOrientation: false keeps the stored pixels, and a broken block is ignored", () => {
    expect(decodeImage(withOrientation(file, 6, true), { applyOrientation: false }).pixels).toEqual(stored.pixels);
    const broken = withOrientation(file, 6, true);
    broken[16] = 200;
    expect(decodeImage(broken).pixels).toEqual(stored.pixels);
  });
});

describe("JPEG encoding", () => {
  test.each([[1, 1, 90], [7, 9, 85], [33, 17, 100], [64, 48, 60], [50, 50, 1]])("%dx%d at quality %d is read the same by djpeg", (width, height, quality) => {
    const file = encodeJpeg(picture(width, height, true), quality);
    const image = decodeImage(file);
    expect([image.width, image.height]).toEqual([width, height]);
    if (djpeg !== null) expect(differences(image, reference(file, width, height)).worst).toBe(0);
  });

  test("the higher the quality, the closer and the larger", () => {
    const source = picture(128, 96, false);
    const rgb = ppm(source).subarray(-128 * 96 * 3);
    const made = [30, 75, 95].map((quality) => {
      const file = encodeJpeg(source, quality);
      return { size: file.length, mean: differences(decodeImage(file), rgb).mean };
    });
    expect(made[0]!.size).toBeLessThan(made[1]!.size);
    expect(made[1]!.size).toBeLessThan(made[2]!.size);
    expect(made[0]!.mean).toBeGreaterThan(made[2]!.mean);
    expect(made[2]!.mean).toBeLessThan(3);
  });

  test.skipIf(cjpeg === null || djpeg === null)("about as close to the original and as large as cjpeg", () => {
    const source = picture(128, 96, false), rgb = ppm(source).subarray(-128 * 96 * 3);
    const ours = encodeJpeg(source, 85), theirs = compress(source, ["-quality", "85"]);
    expect(Math.abs(differences(decodeImage(ours), rgb).mean - differences(decodeImage(theirs), rgb).mean)).toBeLessThan(0.2);
    expect(ours.length).toBeLessThan(theirs.length * 1.05);
  });

  test("transparency is laid over white", () => {
    const image = decodeImage(encodeJpeg({ width: 8, height: 8, pixels: new Uint8Array(256) }, 100));
    expect([...image.pixels.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
  });

  test("refuses a bad quality", () => {
    for (const quality of [0, 101, 50.5, NaN]) expect(() => encodeJpeg(picture(4, 4, false), quality)).toThrow("quality");
  });
});

describe("hostile JPEG", () => {
  const files: [string, Uint8Array][] = [["baseline", encodeJpeg(picture(19, 11, true), 80)]];
  if (cjpeg !== null) {
    const made = mkdtempSync(join(tmpdir(), "native-image-"));
    writeFileSync(join(made, "in.ppm"), ppm(picture(19, 11, true)));
    for (const [name, options] of [["progressive", ["-progressive"]], ["restarts", ["-restart", "1B"]]] as const) {
      files.push([name, new Uint8Array(execFileSync(cjpeg, [...options, join(made, "in.ppm")]))]);
    }
    rmSync(made, { recursive: true, force: true });
  }

  test.each(files)("%s cut at every offset", (_, file) => {
    for (let length = 0; length < file.length; length++) expect(() => decodeImage(file.subarray(0, length))).toThrow("native-image:");
  });

  test.each(files)("%s with any byte changed: an error of ours or an image, never another failure", (_, file) => {
    for (let at = 2; at < file.length; at++) {
      for (const value of [0, 1, 0x3f, 0x80, 0xc2, 0xff]) {
        const broken = file.slice();
        broken[at] = value;
        try {
          const image = decodeImage(broken, { maxPixels: 4096 });
          expect(image.pixels.length).toBe(image.width * image.height * 4);
        } catch (error) {
          expect((error as Error).message).toStartWith("native-image:");
        }
      }
    }
  }, 60_000);

  test("the limit of pixels", () => {
    expect(() => decodeImage(files[0]![1], { maxPixels: 208 })).toThrow("over the limit");
  });
});
