import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { decodeImage, encodePng, type Image } from "./index.ts";

// The oracles: the files are written here with Node's zlib from samples whose RGBA is computed here too, and ffmpeg
// (libpng-independent) reads them back where it is installed.

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(name: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(name), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

interface Spec {
  width: number;
  height: number;
  depth: number;
  colorType: number;
  interlace: boolean;
  transparency: boolean;
  level?: number;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

/** Deterministic samples, with repeats so that transparency keys match something. */
function sampleAt(spec: Spec, x: number, y: number, channel: number): number {
  const most = (1 << spec.depth) - 1;
  if ((x + y * 3) % 5 === 0) return 1 & most;
  return ((x * 40503 + y * 30011 + channel * 7919) >>> 1) % (most + 1);
}

function packRow(samples: number[], depth: number): number[] {
  if (depth === 16) return samples.flatMap((value) => [value >> 8, value & 255]);
  const bytes = new Array<number>(Math.ceil(samples.length * depth / 8)).fill(0);
  samples.forEach((value, i) => { bytes[(i * depth) >> 3]! |= value << (8 - depth - ((i * depth) & 7)); });
  return bytes;
}

/** Every filter in turn, by row. */
function filterPass(rows: number[][], step: number): number[] {
  return rows.flatMap((row, y) => {
    const filter = y % 5, above = rows[y - 1];
    return [filter, ...row.map((value, i) => {
      const a = i < step ? 0 : row[i - step]!, b = above?.[i] ?? 0, c = i < step ? 0 : above?.[i - step] ?? 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      return (value - [0, a, b, (a + b) >> 1, paeth][filter]!) & 255;
    })];
  });
}

function makePng(spec: Spec): { file: Uint8Array; rgba: Uint8Array } {
  const { width, height, depth, colorType } = spec, channels = CHANNELS[colorType]!, most = (1 << depth) - 1;
  const entries = colorType === 3 ? Math.min(1 << depth, 200) : 0;
  const palette = Array.from({ length: entries }, (_, i) => [(i * 53) & 255, (i * 97 + 11) & 255, (i * 29 + 200) & 255]);
  const alphas = spec.transparency && colorType === 3 ? palette.slice(0, Math.ceil(entries / 2)).map((_, i) => (i * 71) & 255) : [];
  const key = [1, 1, 1].map((value) => value & most);
  const value = (x: number, y: number, c: number): number => colorType === 3 ? sampleAt(spec, x, y, c) % entries : sampleAt(spec, x, y, c);
  const passes = spec.interlace ? ADAM7 : ([[0, 0, 1, 1]] as const);
  const raw: number[] = [];
  for (const [x0, y0, dx, dy] of passes) {
    const rows: number[][] = [];
    for (let y = y0; y < height; y += dy) {
      const samples: number[] = [];
      for (let x = x0; x < width; x += dx) for (let c = 0; c < channels; c++) samples.push(value(x, y, c));
      if (samples.length > 0) rows.push(packRow(samples, depth));
    }
    for (const byte of filterPass(rows, Math.max(1, (depth * channels) >> 3))) raw.push(byte);
  }
  const rgba = new Uint8Array(width * height * 4);
  const eight = (v: number): number => depth === 16 ? v >> 8 : Math.round(v * 255 / most);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = Array.from({ length: channels }, (_, c) => value(x, y, c));
      let pixel: number[];
      if (colorType === 3) pixel = [...palette[s[0]!]!, alphas[s[0]!] ?? 255];
      else if (colorType === 0) pixel = [eight(s[0]!), eight(s[0]!), eight(s[0]!), spec.transparency && s[0] === key[0] ? 0 : 255];
      else if (colorType === 4) pixel = [eight(s[0]!), eight(s[0]!), eight(s[0]!), eight(s[1]!)];
      else if (colorType === 2) pixel = [eight(s[0]!), eight(s[1]!), eight(s[2]!), spec.transparency && s.every((v, i) => v === key[i]) ? 0 : 255];
      else pixel = s.map(eight);
      rgba.set(pixel, (y * width + x) * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([depth, colorType, 0, 0, spec.interlace ? 1 : 0], 8);
  const parts = [SIGNATURE, chunk("IHDR", ihdr)];
  if (colorType === 3) parts.push(chunk("PLTE", Uint8Array.from(palette.flat())));
  if (alphas.length > 0) parts.push(chunk("tRNS", Uint8Array.from(alphas)));
  if (spec.transparency && (colorType === 0 || colorType === 2)) {
    parts.push(chunk("tRNS", Uint8Array.from(key.slice(0, channels).flatMap((v) => [v >> 8, v & 255]))));
  }
  const packed = deflateSync(Uint8Array.from(raw), { level: spec.level ?? 9 });
  // Two IDAT chunks: the stream does not care where it is cut.
  const cut = packed.length >> 1;
  parts.push(chunk("tEXt", Buffer.from("a\0b")), chunk("IDAT", packed.subarray(0, cut)), chunk("IDAT", packed.subarray(cut)), chunk("IEND", new Uint8Array(0)));
  return { file: new Uint8Array(Buffer.concat(parts)), rgba };
}

const KINDS: [number, number[]][] = [[0, [1, 2, 4, 8, 16]], [2, [8, 16]], [3, [1, 2, 4, 8]], [4, [8, 16]], [6, [8, 16]]];
const SIZES: [number, number][] = [[1, 1], [3, 2], [5, 9], [17, 13], [40, 33]];

describe("PNG decoding", () => {
  test("every colour type, depth, filter, Adam7 and tRNS give the exact pixels", () => {
    let cases = 0;
    for (const [colorType, depths] of KINDS) {
      for (const depth of depths) {
        for (const [width, height] of SIZES) {
          for (const interlace of [false, true]) {
            for (const transparency of colorType === 4 || colorType === 6 ? [false] : [false, true]) {
              const spec = { width, height, depth, colorType, interlace, transparency };
              const { file, rgba } = makePng(spec);
              const image = decodeImage(file);
              expect([image.width, image.height]).toEqual([width, height]);
              expect({ spec, pixels: Buffer.from(image.pixels).toString("hex") }).toEqual({ spec, pixels: Buffer.from(rgba).toString("hex") });
              cases += 1;
            }
          }
        }
      }
    }
    expect(cases).toBe(260);
  });

  test("stored and fixed blocks, and matches far back", () => {
    for (const level of [0, 1, 9]) {
      const { file, rgba } = makePng({ width: 200, height: 180, depth: 8, colorType: 6, interlace: false, transparency: false, level });
      expect(Buffer.from(decodeImage(file).pixels).equals(Buffer.from(rgba))).toBe(true);
    }
  });

  const ffmpeg = Bun.which("ffmpeg");
  test.skipIf(ffmpeg === null)("same pixels as ffmpeg (skipped without ffmpeg)", () => {
    const folder = mkdtempSync(join(tmpdir(), "native-image-"));
    try {
      for (const [colorType, depth, interlace] of [[2, 8, false], [6, 8, true], [3, 4, false], [0, 8, true], [0, 1, false], [4, 8, false]] as const) {
        const { file } = makePng({ width: 31, height: 22, depth, colorType, interlace, transparency: false });
        writeFileSync(join(folder, "a.png"), file);
        const expected = execFileSync(ffmpeg!, ["-v", "error", "-i", join(folder, "a.png"), "-f", "rawvideo", "-pix_fmt", "rgba", "-"]);
        expect(Buffer.from(decodeImage(file).pixels).equals(expected)).toBe(true);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("PNG encoding", () => {
  const image = (width: number, height: number, pixel: (x: number, y: number) => number[]): Image => {
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(pixel(x, y), (y * width + x) * 4);
    return { width, height, pixels };
  };
  let seed = 7;
  const random = (): number => (seed = (seed * 48271) % 2147483647) & 255;
  const cases: [string, Image][] = [
    ["one pixel", image(1, 1, () => [1, 2, 3, 255])],
    ["gradient", image(300, 200, (x, y) => [x & 255, y, (x + y) & 255, 255])],
    ["noise with alpha, several blocks", image(160, 300, () => [random(), random(), random(), random()])],
    ["flat, long matches", image(700, 90, () => [9, 9, 9, 255])],
    ["few symbols, skewed codes", image(400, 400, () => [random() > 250 ? 1 : 0, 0, 0, 255])],
  ];

  test.each(cases)("%s: Node inflates it and the pixels come back", (_, original) => {
    const file = encodePng(original);
    expect(decodeImage(file).pixels).toEqual(original.pixels);
    // Node checks the Adler-32 and the codes, which our inflate takes on trust.
    const length = new DataView(file.buffer, file.byteOffset).getUint32(33);
    const channels = file[25] === 6 ? 4 : 3;
    expect(inflateSync(file.subarray(41, 41 + length)).length).toBe(original.height * (original.width * channels + 1));
  });

  test("compresses what repeats", () => {
    expect(encodePng(cases[3]![1]).length).toBeLessThan(1500);
    expect(encodePng(cases[1]![1]).length).toBeLessThan(6000);
  });

  test("refuses pixels of the wrong length", () => {
    expect(() => encodePng({ width: 2, height: 2, pixels: new Uint8Array(3) })).toThrow("native-image: pixels");
  });
});

describe("hostile PNG", () => {
  const { file } = makePng({ width: 9, height: 7, depth: 8, colorType: 6, interlace: true, transparency: false });

  test("cut at every offset", () => {
    for (let length = 0; length < file.length; length++) expect(() => decodeImage(file.subarray(0, length))).toThrow("native-image:");
  });

  test("any byte changed: an error of ours or an image, never another failure", () => {
    for (let at = 8; at < file.length; at++) {
      for (const flip of [1, 0x80, 0xff]) {
        const broken = file.slice();
        broken[at]! ^= flip;
        try {
          decodeImage(broken, { maxPixels: 4096 });
        } catch (error) {
          expect((error as Error).message).toStartWith("native-image:");
        }
      }
    }
  });

  test("corrupt deflate inside valid chunks", () => {
    const good = deflateSync(new Uint8Array(29 * 7).fill(3));
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(7, 0);
    ihdr.writeUInt32BE(7, 4);
    ihdr.set([8, 6, 0, 0, 0], 8);
    let seed = 11;
    for (let round = 0; round < 3000; round++) {
      const bytes = Uint8Array.from(good);
      for (let i = 0; i < 3; i++) bytes[2 + ((seed = (seed * 48271) % 2147483647) % (bytes.length - 2))] = seed & 255;
      const png = new Uint8Array(Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", bytes), chunk("IEND", new Uint8Array(0))]));
      try {
        decodeImage(png);
      } catch (error) {
        expect((error as Error).message).toStartWith("native-image:");
      }
    }
  });

  test("a header that asks for too much is refused before it allocates", () => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(0x7fffffff, 0);
    ihdr.writeUInt32BE(0x7fffffff, 4);
    ihdr.set([8, 6, 0, 0, 0], 8);
    const bomb = new Uint8Array(Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IEND", new Uint8Array(0))]));
    expect(() => decodeImage(bomb)).toThrow("over the limit");
    expect(() => decodeImage(file, { maxPixels: 62 })).toThrow("over the limit");
    expect(decodeImage(file, { maxPixels: 63 }).width).toBe(9);
  });

  test("not an image", () => {
    expect(() => decodeImage(new Uint8Array([1, 2, 3]))).toThrow("not a PNG or a JPEG");
    expect(() => decodeImage(new Uint8Array(0))).toThrow("not a PNG or a JPEG");
  });
});
