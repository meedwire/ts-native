// RGB when every pixel is opaque, RGBA otherwise; 8 bits, no interlace.
import { crc32 } from "./checksum.ts";
import { deflateZlib, Output } from "./deflate.ts";
import { checkImage, words, type Image } from "./image.ts";
import { zeroTable } from "./jpeg-tables.ts";
import { PNG_SIGNATURE } from "./png-decode.ts";

function writeWord(out: Output, value: number): void {
  out.byte(value >>> 24);
  out.byte((value >>> 16) & 255);
  out.byte((value >>> 8) & 255);
  out.byte(value & 255);
}

/** The four letters of a chunk, as bytes. */
const IHDR: readonly number[] = [73, 72, 68, 82], IDAT: readonly number[] = [73, 68, 65, 84], IEND: readonly number[] = [73, 69, 78, 68];

function chunk(out: Output, name: readonly number[], data: Uint8Array): void {
  writeWord(out, data.length);
  const start = out.length;
  for (const letter of name) out.byte(letter);
  out.append(data);
  writeWord(out, crc32(out.bytes, start, out.length));
}

/** What a filter leaves of each byte of `row`, into `out`; returns how large the residues are, as signed bytes. */
function filterRow(filter: number, row: number[], above: number[], channels: number, out: number[]): number {
  const length = out.length;
  let cost = 0;
  for (let i = 0; i < length; i++) {
    // The first `channels` entries of a row are zeros: there is nothing to the left of the first pixel.
    const value: number = row[i + channels] ?? 0;
    let guess = 0;
    if (filter === 1) guess = row[i] ?? 0;
    else if (filter === 2) guess = above[i + channels] ?? 0;
    else if (filter === 4) {
      const left: number = row[i] ?? 0, up: number = above[i + channels] ?? 0, corner: number = above[i] ?? 0;
      const toLeft = Math.abs(up - corner), toAbove = Math.abs(left - corner), toCorner = Math.abs(left + up - corner - corner);
      guess = toLeft <= toAbove && toLeft <= toCorner ? left : toAbove <= toCorner ? up : corner;
    }
    const residue = (value - guess) & 255;
    out[i] = residue;
    cost += residue < 128 ? residue : 256 - residue;
  }
  return cost;
}

/** The rows with their filter byte: for each row, of Sub, Up and Paeth, the one whose residues are smallest. */
function filterRows(image: Image, channels: number): Uint8Array {
  const width = image.width, height = image.height, pixels = words(image.pixels), rowBytes = width * channels;
  const data = new Uint8Array(height * (rowBytes + 1));
  let row = zeroTable(rowBytes + channels), above = zeroTable(rowBytes + channels);
  let best = zeroTable(rowBytes), tried = zeroTable(rowBytes);
  // Trying every filter on every row costs more than it saves: the one in use is tried again every row, the others
  // every eighth.
  let chosen = 4;
  for (let y = 0; y < height; y++) {
    const free = above;
    above = row;
    row = free;
    const from = y * width;
    for (let x = 0, at = channels; x < width; x++, at += channels) {
      const color: number = pixels[from + x] ?? 0;
      row[at] = color & 255;
      row[at + 1] = (color >> 8) & 255;
      row[at + 2] = (color >> 16) & 255;
      if (channels === 4) row[at + 3] = (color >>> 24) & 255;
    }
    let least = filterRow(chosen, row, above, channels, best);
    if (y % 8 === 0) {
      for (const filter of [1, 2, 4]) {
        if (filter === chosen) continue;
        const cost = filterRow(filter, row, above, channels, tried);
        if (cost < least) {
          least = cost;
          chosen = filter;
          const spare = best;
          best = tried;
          tried = spare;
        }
      }
    }
    const start = y * (rowBytes + 1);
    data[start] = chosen;
    for (let i = 0; i < rowBytes; i++) data[start + 1 + i] = best[i] ?? 0;
  }
  return data;
}

export function encodePng(image: Image): Uint8Array {
  checkImage(image);
  const pixels = image.pixels;
  let channels = 3;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) {
      channels = 4;
      break;
    }
  }
  const header = new Output(13);
  writeWord(header, image.width);
  writeWord(header, image.height);
  for (const value of [8, channels === 3 ? 2 : 6, 0, 0, 0]) header.byte(value);
  const packed = deflateZlib(filterRows(image, channels));
  const out = new Output(packed.length + 64);
  for (const byte of PNG_SIGNATURE) out.byte(byte);
  chunk(out, IHDR, header.done());
  chunk(out, IDAT, packed);
  chunk(out, IEND, new Uint8Array(0));
  return out.done();
}
