// Bun, not ts-native: the pictures that a reader of a system is asked to read, and what has to come. Each quarter of the picture has a color, and
// where each color went is what is looked at. The JPEG is made by `sips`, so this runs on a Mac.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

type Color = readonly [number, number, number, number];
const WIDE = 64, HIGH = 32;

function pngOf(quarters: readonly Color[]): Buffer {
  const rows = Buffer.alloc(HIGH * (1 + WIDE * 4));
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) rows.set(quarters[(y < HIGH / 2 ? 0 : 2) + (x < WIDE / 2 ? 0 : 1)] ?? [], y * (1 + WIDE * 4) + 1 + x * 4);
  const part = (name: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(name, "latin1"), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDE, 0);
  head.writeUInt32BE(HIGH, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))]);
}
// Only what makes the picture: without the profile and the EXIF of `sips`, and with the orientation that was asked.
function jpegOf(whole: Buffer, orientation: number): Buffer {
  const kept = [whole.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, 34, ...Buffer.from("Exif\0\0MM\0*\0\0\0\b\0\x01\x01\x12\0\x03\0\0\0\x01\0", "latin1"), orientation, 0, 0, 0, 0, 0, 0])];
  let at = 2;
  while (whole[at + 1] !== 0xda) {
    const next = at + 2 + whole.readUInt16BE(at + 2), kind = whole[at + 1] ?? 0;
    if (kind < 0xe0 || kind > 0xef) kept.push(whole.subarray(at, next));
    at = next;
  }
  return Buffer.concat([...kept, whole.subarray(at)]);
}

const RED: Color = [255, 0, 0, 255], GREEN: Color = [0, 255, 0, 255], BLUE: Color = [0, 0, 255, 255], WHITE: Color = [255, 255, 255, 255], CLEAR: Color = [0, 0, 0, 0], HALF: Color = [255, 0, 0, 128];
export const PLAIN = [RED, GREEN, BLUE, WHITE];
export const plainPng = (): Buffer => pngOf(PLAIN);
// Which quarter of the file each quarter shows, for each orientation of EXIF.
const TURNED = [[0, 1, 2, 3], [1, 0, 3, 2], [3, 2, 1, 0], [2, 3, 0, 1], [0, 2, 1, 3], [2, 0, 3, 1], [3, 1, 2, 0], [1, 3, 0, 2]];

// SIZE is the picture's own, DECODED the one asked, and COLORS the quarters, left to right and top to bottom.
export interface PictureCase { name: string; bytes: Buffer; most: number; size: string; decoded: string; colors: readonly Color[]; }
export function pictureCases(): PictureCase[] {
  const folder = mkdtempSync(join(tmpdir(), "pictures-")), from = join(folder, "a.png"), to = join(folder, "a.jpg");
  writeFileSync(from, plainPng());
  const made = spawnSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "best", from, "--out", to]);
  if (made.status !== 0) throw new Error("sips");
  const jpeg = readFileSync(to), soft = [CLEAR, HALF, BLUE, HALF];
  rmSync(folder, { recursive: true, force: true });
  const cases: PictureCase[] = [
    { name: "PNG", bytes: plainPng(), most: 4096, size: "64x32", decoded: "64x32", colors: PLAIN },
    { name: "PNG, smaller", bytes: plainPng(), most: 16, size: "64x32", decoded: "16x8", colors: PLAIN },
    { name: "PNG with alpha", bytes: pngOf(soft), most: 4096, size: "64x32", decoded: "64x32", colors: soft },
    { name: "PNG with alpha, smaller", bytes: pngOf(soft), most: 16, size: "64x32", decoded: "16x8", colors: soft },
  ];
  for (const [k, places] of TURNED.entries()) {
    const colors = places.map((place) => PLAIN[place] ?? CLEAR), bytes = jpegOf(jpeg, k + 1), size = k < 4 ? "64x32" : "32x64";
    cases.push({ name: `JPEG, orientation ${k + 1}`, bytes, most: 4096, size, decoded: size, colors }, { name: `JPEG, orientation ${k + 1}, smaller`, bytes, most: 16, size, decoded: k < 4 ? "16x8" : "8x16", colors });
  }
  return cases;
}
// What is wrong in the line of `picture-line.ts`, or nothing. A JPEG loses a little of each color. The state is that of `solid.ts`: 3 when nothing shows
// through the picture.
export function pictureFault(said: string, wanted: { size: string; decoded: string; colors: readonly Color[] }): string {
  const got = /PICTURE (\S+) (\S+) state (\S+) (.*)/.exec(said), colors = (got?.[4] ?? "").trim().split(" ").map((color) => color.split(",").map(Number));
  const near = wanted.colors.every((color, k) => color.every((value, c) => Math.abs((colors[k]?.[c] ?? -1000) - value) <= 6));
  const state = wanted.colors.every((color) => color[3] === 255) ? "3" : "1";
  return got?.[1] === wanted.size && got[2] === wanted.decoded && got[3] === state && near ? "" : `${said.trim().slice(-200)}, wanted ${wanted.size} ${wanted.decoded} state ${state} ${wanted.colors.join(" ")}`;
}
