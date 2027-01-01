// Baseline JPEG with the tables of the standard (Annex K), scaled by quality as libjpeg does, and its integer forward
// DCT (jfdctint.c). Alpha has no place in a JPEG: the image is laid over white.
import { mem } from "native:mem";
import { Output } from "./deflate.ts";
import { checkImage, imageError, type Image } from "./image.ts";
import { ZIGZAG, zeroTable } from "./jpeg-tables.ts";

const LUMA: readonly number[] = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA: readonly number[] = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];
// Each table: how many codes of each length 1..16, then the symbols.
const DC_LUMA: readonly number[] = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CHROMA: readonly number[] = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_LUMA: readonly number[] = [
  0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125,
  1, 2, 3, 0, 4, 17, 5, 18, 33, 49, 65, 6, 19, 81, 97, 7, 34, 113, 20, 50, 129, 145, 161, 8, 35, 66, 177, 193, 21, 82, 209, 240,
  36, 51, 98, 114, 130, 9, 10, 22, 23, 24, 25, 26, 37, 38, 39, 40, 41, 42, 52, 53, 54, 55, 56, 57, 58, 67, 68, 69, 70, 71, 72, 73,
  74, 83, 84, 85, 86, 87, 88, 89, 90, 99, 100, 101, 102, 103, 104, 105, 106, 115, 116, 117, 118, 119, 120, 121, 122, 131, 132, 133,
  134, 135, 136, 137, 138, 146, 147, 148, 149, 150, 151, 152, 153, 154, 162, 163, 164, 165, 166, 167, 168, 169, 170, 178, 179, 180,
  181, 182, 183, 184, 185, 186, 194, 195, 196, 197, 198, 199, 200, 201, 202, 210, 211, 212, 213, 214, 215, 216, 217, 218, 225, 226,
  227, 228, 229, 230, 231, 232, 233, 234, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250,
];
const AC_CHROMA: readonly number[] = [
  0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119,
  0, 1, 2, 3, 17, 4, 5, 33, 49, 6, 18, 65, 81, 7, 97, 113, 19, 34, 50, 129, 8, 20, 66, 145, 161, 177, 193, 9, 35, 51, 82, 240,
  21, 98, 114, 209, 10, 22, 36, 52, 225, 37, 241, 23, 24, 25, 26, 38, 39, 40, 41, 42, 53, 54, 55, 56, 57, 58, 67, 68, 69, 70, 71,
  72, 73, 74, 83, 84, 85, 86, 87, 88, 89, 90, 99, 100, 101, 102, 103, 104, 105, 106, 115, 116, 117, 118, 119, 120, 121, 122, 130,
  131, 132, 133, 134, 135, 136, 137, 138, 146, 147, 148, 149, 150, 151, 152, 153, 154, 162, 163, 164, 165, 166, 167, 168, 169,
  170, 178, 179, 180, 181, 182, 183, 184, 185, 186, 194, 195, 196, 197, 198, 199, 200, 201, 202, 210, 211, 212, 213, 214, 215,
  216, 217, 218, 226, 227, 228, 229, 230, 231, 232, 233, 234, 242, 243, 244, 245, 246, 247, 248, 249, 250,
];

export interface JpegEncodeOptions {
  /** Colour at half the width and height. By default below quality 90. */
  subsample?: boolean;
}

interface Code {
  value: number[];
  length: number[];
}

function huffmanCode(table: readonly number[]): Code {
  const code: Code = { value: zeroTable(256), length: zeroTable(256) };
  let next = 0, index = 16;
  for (let length = 1; length <= 16; length++) {
    for (let i = table[length - 1] ?? 0; i > 0; i--) {
      const symbol = table[index] ?? 0;
      code.value[symbol] = next;
      code.length[symbol] = length;
      next += 1;
      index += 1;
    }
    next *= 2;
  }
  return code;
}


// What a scan works with is in one table of int32, in this order: the channels (64 steps, then 256 codes and their 256 lengths, of DC and of AC),
// the order of a block, a block, the state of the scan and the samples of one MCU. Raw memory: a `number[]` there cost three times as much. Nothing
// of it is of the module: two threads may encode at once.
const CHANNEL = 256 + 4 * 1024, ORDER = CHANNEL * 2, BLOCK = ORDER + 256, STATE = BLOCK + 256, SAMPLES = STATE + 32;
const addressOf = (view: Int32Array | Uint8Array): number => mem.addr(mem.bytes(view));

function forwardDct(data: number): void {
  for (let pass = 0; pass < 2; pass++) {
    const next = pass === 0 ? 4 : 32, line = pass === 0 ? 32 : 4;
    // The first pass keeps two extra bits, which the second drops.
    const shift = pass === 0 ? 11 : 15, half = 1 << (shift - 1);
    for (let i = 0; i < 8; i++) {
      const p = data + i * line;
      const d0 = mem.readI32(p, 0), d1 = mem.readI32(p, next), d2 = mem.readI32(p, next * 2), d3 = mem.readI32(p, next * 3);
      const d4 = mem.readI32(p, next * 4), d5 = mem.readI32(p, next * 5), d6 = mem.readI32(p, next * 6), d7 = mem.readI32(p, next * 7);
      const s0 = d0 + d7, s1 = d1 + d6, s2 = d2 + d5, s3 = d3 + d4;
      const o7 = d0 - d7, o6 = d1 - d6, o5 = d2 - d5, o4 = d3 - d4;
      const t10 = s0 + s3, t13 = s0 - s3, t11 = s1 + s2, t12 = s1 - s2;
      mem.writeI32(p, 0, pass === 0 ? (t10 + t11) << 2 : (t10 + t11 + 2) >> 2);
      mem.writeI32(p, next * 4, pass === 0 ? (t10 - t11) << 2 : (t10 - t11 + 2) >> 2);
      const even = (t12 + t13) * 4433;
      mem.writeI32(p, next * 2, (even + t13 * 6270 + half) >> shift);
      mem.writeI32(p, next * 6, (even - t12 * 15137 + half) >> shift);
      const z5 = (o4 + o6 + o5 + o7) * 9633;
      const z1 = -(o4 + o7) * 7373, z2 = -(o5 + o6) * 20995;
      const z3 = z5 - (o4 + o6) * 16069, z4 = z5 - (o5 + o7) * 3196;
      mem.writeI32(p, next * 7, (o4 * 2446 + z1 + z3 + half) >> shift);
      mem.writeI32(p, next * 5, (o5 * 16819 + z2 + z4 + half) >> shift);
      mem.writeI32(p, next * 3, (o6 * 25172 + z2 + z3 + half) >> shift);
      mem.writeI32(p, next, (o7 * 12299 + z1 + z4 + half) >> shift);
    }
  }
}

// The state of the scan: the line that is being written, its bytes that are ready, and the bits of the next one with how many they are.
const LINE = STATE, READY = STATE + 8, HELD = STATE + 12, BITS = STATE + 16;
function put(work: number, value: number, count: number): void {
  let have = mem.readI32(work, HELD) + count;
  const word = ((mem.readI32(work, BITS) << count) | value) & 0xffffff;
  if (have >= 8) {
    const line = mem.readUsize(work, LINE);
    let ready = mem.readI32(work, READY);
    while (have >= 8) {
      have -= 8;
      const byte = (word >>> have) & 255;
      mem.writeU8(line, ready, byte);
      ready += 1;
      if (byte === 255) { mem.writeU8(line, ready, 0); ready += 1; }
    }
    mem.writeI32(work, READY, ready);
  }
  mem.writeI32(work, HELD, have);
  mem.writeI32(work, BITS, word);
}
function coefficient(work: number, codes: number, run: number, value: number): void {
  let magnitude = value < 0 ? -value : value, size = 0;
  while (magnitude >= 1) { magnitude *= 0.5; size += 1; }
  const symbol = (run * 16 + size) * 4;
  put(work, mem.readI32(codes, symbol), mem.readI32(codes, 1024 + symbol));
  if (size > 0) put(work, (value < 0 ? value - 1 : value) & ((1 << size) - 1), size);
}
/** DCT, quantization and Huffman coding of the block, which it uses up, in the channel of TABLES. Returns its DC level. */
function encodeBlock(work: number, tables: number, previous: number): number {
  const block = work + BLOCK, ac = tables + 256 + 2048;
  forwardDct(block);
  let run = 0, first = 0;
  for (let k = 0; k < 64; k++) {
    const place = mem.readI32(work, ORDER + k * 4), raw = mem.readI32(block, place), step = mem.readI32(tables, place), size = (raw < 0 ? -raw : raw) + (step >> 1);
    // Rounded half away from zero; the DCT's output is eight times the coefficient. Most are zero, and need no division.
    if (size < step && k > 0) { run += 1; continue; }
    const whole = (size / step) | 0, level = raw < 0 ? -whole : whole;
    if (k === 0) { first = level; coefficient(work, tables + 256, 0, level - previous); continue; }
    while (run > 15) { put(work, mem.readI32(ac, 960), mem.readI32(ac, 1984)); run -= 16; }
    coefficient(work, ac, run, level);
    run = 0;
  }
  if (run > 0) put(work, mem.readI32(ac, 0), mem.readI32(ac, 1024));
  return first;
}
function fillChannel(work: Int32Array, from: number, quantization: readonly number[], dc: Code, ac: Code): void {
  for (let i = 0; i < 64; i++) work[from + i] = (quantization[i] ?? 1) * 8;
  for (let i = 0; i < 256; i++) {
    work[from + 64 + i] = dc.value[i] ?? 0;
    work[from + 320 + i] = dc.length[i] ?? 0;
    work[from + 576 + i] = ac.value[i] ?? 0;
    work[from + 832 + i] = ac.length[i] ?? 0;
  }
}

function scaled(table: readonly number[], quality: number): number[] {
  const scale = quality < 50 ? Math.floor(5000 / quality) : 200 - quality * 2;
  return table.map((value) => Math.max(1, Math.min(255, Math.floor((value * scale + 50) / 100))));
}

function marker(out: Output, code: number, data: readonly number[]): void {
  out.byte(255);
  out.byte(code);
  out.byte((data.length + 2) >> 8);
  out.byte((data.length + 2) & 255);
  for (const value of data) out.byte(value);
}

/** `quality` from 1 to 100. */
export function encodeJpeg(image: Image, quality = 85, options: JpegEncodeOptions = {}): Uint8Array {
  checkImage(image);
  const width = image.width, height = image.height;
  if (width > 65535 || height > 65535) throw imageError("JPEG: no side may pass 65535");
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw imageError("JPEG: quality must be 1 to 100");
  const factor = options.subsample ?? quality < 90 ? 2 : 1;
  const luma = scaled(LUMA, quality), chroma = scaled(CHROMA, quality);
  const out = new Output(Math.floor(width * height / 4) + 1024);
  out.byte(255);
  out.byte(216);
  marker(out, 0xe0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  marker(out, 0xdb, [0].concat(ZIGZAG.map((at) => luma[at] ?? 0)));
  marker(out, 0xdb, [1].concat(ZIGZAG.map((at) => chroma[at] ?? 0)));
  marker(out, 0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, factor * 17, 0, 2, 17, 1, 3, 17, 1]);
  marker(out, 0xc4, [0].concat(DC_LUMA));
  marker(out, 0xc4, [16].concat(AC_LUMA));
  marker(out, 0xc4, [1].concat(DC_CHROMA));
  marker(out, 0xc4, [17].concat(AC_CHROMA));
  marker(out, 0xda, [3, 1, 0, 2, 17, 3, 17, 0, 63, 0]);

  const side = 8 * factor, plane = side * side * 4, room = new Int32Array((SAMPLES + plane * 3) / 4);
  fillChannel(room, 0, luma, huffmanCode(DC_LUMA), huffmanCode(AC_LUMA));
  fillChannel(room, CHANNEL / 4, chroma, huffmanCode(DC_CHROMA), huffmanCode(AC_CHROMA));
  for (let k = 0; k < 64; k++) room[ORDER / 4 + k] = (ZIGZAG[k] ?? 0) * 4;
  // What a line of MCUs takes at most: 64 coefficients of 26 bits in each block, and a zero after each byte.
  const line = new Uint8Array(Math.ceil(width / side) * (factor * factor + 2) * 64 * 7 + 16);
  let dcY = 0, dcB = 0, dcR = 0;
  for (let top = 0; top < height; top += side) {
    // The addresses are good while the tables are in use, which each line makes sure of.
    const work = addressOf(room), source = addressOf(image.pixels), ys = work + SAMPLES, blues = ys + plane, reds = blues + plane, block = work + BLOCK;
    mem.writeUsize(work, LINE, addressOf(line));
    mem.writeI32(work, READY, 0);
    for (let left = 0; left < width; left += side) {
      for (let v = 0; v < side; v++) {
        const row = source + Math.min(top + v, height - 1) * width * 4;
        let to = v * side * 4;
        for (let h = 0; h < side; h++, to += 4) {
          const place = left + h, color = mem.readU32(row, (place < width ? place : width - 1) * 4);
          let red = color & 255, green = (color >>> 8) & 255, blue = (color >>> 16) & 255;
          const alpha = color >>> 24;
          if (alpha !== 255) {
            const rest = (255 - alpha) * 255 + 127;
            red = ((red * alpha + rest) / 255) | 0;
            green = ((green * alpha + rest) / 255) | 0;
            blue = ((blue * alpha + rest) / 255) | 0;
          }
          // jccolor.c, in 16 bits of fraction, centered on zero.
          mem.writeI32(ys, to, ((19595 * red + 38470 * green + 7471 * blue + 32768) >> 16) - 128);
          mem.writeI32(blues, to, (-11059 * red - 21709 * green + 32768 * blue + 32767) >> 16);
          mem.writeI32(reds, to, (32768 * red - 27439 * green - 5329 * blue + 32767) >> 16);
        }
      }
      for (let v = 0; v < factor; v++) {
        for (let h = 0; h < factor; h++) {
          for (let y = 0; y < 8; y++) mem.copy(block + y * 32, ys + ((v * 8 + y) * side + h * 8) * 4, 32);
          dcY = encodeBlock(work, work, dcY);
        }
      }
      for (let channel = 0; channel < 2; channel++) {
        const samples = channel === 0 ? blues : reds;
        if (factor === 1) mem.copy(block, samples, 256);
        else for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const p = samples + (y * 32 + x * 2) * 4;
            // The bias alternates so the halves do not all round one way.
            mem.writeI32(block, (y * 8 + x) * 4, (mem.readI32(p, 0) + mem.readI32(p, 4) + mem.readI32(p, 64) + mem.readI32(p, 68) + 1 + (x & 1)) >> 2);
          }
        }
        if (channel === 0) dcB = encodeBlock(work, work + CHANNEL, dcB); else dcR = encodeBlock(work, work + CHANNEL, dcR);
      }
    }
    // Read from the table itself: it is in use up to here.
    out.append(line.subarray(0, room[READY / 4] ?? 0));
  }
  // The last byte is completed with ones.
  const held = room[HELD / 4] ?? 0;
  if (held > 0) {
    const work = addressOf(room);
    mem.writeUsize(work, LINE, addressOf(line));
    mem.writeI32(work, READY, 0);
    put(work, (1 << (8 - held)) - 1, 8 - held);
    out.append(line.subarray(0, room[READY / 4] ?? 0));
  }
  out.byte(255);
  out.byte(217);
  return out.done();
}
