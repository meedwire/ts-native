// Baseline JPEG with the tables of the standard (Annex K), scaled by quality as libjpeg does, and its integer forward
// DCT (jfdctint.c). Alpha has no place in a JPEG: the image is laid over white.
import { Output } from "./deflate.ts";
import { checkImage, imageError, words, type Image } from "./image.ts";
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

/** The scan's bits, from the high one, with a zero after every FF. */
class BitWriter {
  out: Output;
  bits = 0;
  held = 0;

  constructor(out: Output) {
    this.out = out;
  }

  put(value: number, count: number): void {
    this.bits = ((this.bits << count) | value) & 0xffffff;
    this.held += count;
    while (this.held >= 8) {
      this.held -= 8;
      const byte = (this.bits >>> this.held) & 255;
      this.out.byte(byte);
      if (byte === 255) this.out.byte(0);
    }
  }

  /** Huffman code of `run` and the size of `value`, then the bits of the value. */
  coefficient(code: Code, run: number, value: number): void {
    let magnitude = value < 0 ? -value : value, size = 0;
    while (magnitude > 0) {
      magnitude >>= 1;
      size += 1;
    }
    const symbol = run * 16 + size;
    this.put(code.value[symbol] ?? 0, code.length[symbol] ?? 0);
    if (size > 0) this.put((value < 0 ? value - 1 : value) & ((1 << size) - 1), size);
  }
}

function forwardDct(data: number[]): void {
  for (let pass = 0; pass < 2; pass++) {
    const next = pass === 0 ? 1 : 8, line = pass === 0 ? 8 : 1;
    // The first pass keeps two extra bits, which the second drops.
    const shift = pass === 0 ? 11 : 15, half = 1 << (shift - 1);
    for (let i = 0; i < 8; i++) {
      const at = i * line;
      const d0 = data[at] ?? 0, d1 = data[at + next] ?? 0, d2 = data[at + next * 2] ?? 0, d3 = data[at + next * 3] ?? 0;
      const d4 = data[at + next * 4] ?? 0, d5 = data[at + next * 5] ?? 0, d6 = data[at + next * 6] ?? 0, d7 = data[at + next * 7] ?? 0;
      const s0 = d0 + d7, s1 = d1 + d6, s2 = d2 + d5, s3 = d3 + d4;
      const o7 = d0 - d7, o6 = d1 - d6, o5 = d2 - d5, o4 = d3 - d4;
      const t10 = s0 + s3, t13 = s0 - s3, t11 = s1 + s2, t12 = s1 - s2;
      data[at] = pass === 0 ? (t10 + t11) * 4 : (t10 + t11 + 2) >> 2;
      data[at + next * 4] = pass === 0 ? (t10 - t11) * 4 : (t10 - t11 + 2) >> 2;
      const even = (t12 + t13) * 4433;
      data[at + next * 2] = (even + t13 * 6270 + half) >> shift;
      data[at + next * 6] = (even - t12 * 15137 + half) >> shift;
      const z5 = (o4 + o6 + o5 + o7) * 9633;
      const z1 = -(o4 + o7) * 7373, z2 = -(o5 + o6) * 20995;
      const z3 = z5 - (o4 + o6) * 16069, z4 = z5 - (o5 + o7) * 3196;
      data[at + next * 7] = (o4 * 2446 + z1 + z3 + half) >> shift;
      data[at + next * 5] = (o5 * 16819 + z2 + z4 + half) >> shift;
      data[at + next * 3] = (o6 * 25172 + z2 + z3 + half) >> shift;
      data[at + next] = (o7 * 12299 + z1 + z4 + half) >> shift;
    }
  }
}

interface Channel {
  quantization: number[];
  dc: Code;
  ac: Code;
  previous: number;
}

/** DCT, quantization and Huffman coding of the block of samples in `data`, which it uses up. */
function encodeBlock(writer: BitWriter, data: number[], channel: Channel): void {
  forwardDct(data);
  const quantization = channel.quantization, ac = channel.ac;
  let run = 0;
  for (let k = 0; k < 64; k++) {
    const at = ZIGZAG[k] ?? 0, raw = data[at] ?? 0, step = (quantization[at] ?? 1) * 8;
    // Rounded half away from zero; the DCT's output is eight times the coefficient.
    const level = raw < 0 ? -Math.floor((step / 2 - raw) / step) : Math.floor((raw + step / 2) / step);
    if (k === 0) {
      writer.coefficient(channel.dc, 0, level - channel.previous);
      channel.previous = level;
    } else if (level === 0) run += 1;
    else {
      while (run > 15) {
        writer.put(ac.value[240] ?? 0, ac.length[240] ?? 0);
        run -= 16;
      }
      writer.coefficient(ac, run, level);
      run = 0;
    }
  }
  if (run > 0) writer.put(ac.value[0] ?? 0, ac.length[0] ?? 0);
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

  const writer = new BitWriter(out);
  const first: Channel = { quantization: luma, dc: huffmanCode(DC_LUMA), ac: huffmanCode(AC_LUMA), previous: 0 };
  const chromaDc = huffmanCode(DC_CHROMA), chromaAc = huffmanCode(AC_CHROMA);
  const second: Channel = { quantization: chroma, dc: chromaDc, ac: chromaAc, previous: 0 };
  const third: Channel = { quantization: chroma, dc: chromaDc, ac: chromaAc, previous: 0 };
  const side = 8 * factor, pixels = words(image.pixels);
  // One MCU in YCbCr, the edges of the image repeated past it, and the block being coded.
  const ys = zeroTable(side * side), blues = zeroTable(side * side), reds = zeroTable(side * side), block = zeroTable(64);
  for (let top = 0; top < height; top += side) {
    for (let left = 0; left < width; left += side) {
      for (let v = 0; v < side; v++) {
        const row = Math.min(top + v, height - 1) * width;
        for (let h = 0; h < side; h++) {
          const color: number = pixels[row + Math.min(left + h, width - 1)] ?? 0;
          let red = color & 255, green = (color >> 8) & 255, blue = (color >> 16) & 255;
          const alpha = (color >>> 24) & 255;
          if (alpha !== 255) {
            const rest = (255 - alpha) * 255 + 127;
            red = Math.floor((red * alpha + rest) / 255);
            green = Math.floor((green * alpha + rest) / 255);
            blue = Math.floor((blue * alpha + rest) / 255);
          }
          const to = v * side + h;
          // jccolor.c, in 16 bits of fraction, centered on zero.
          ys[to] = ((19595 * red + 38470 * green + 7471 * blue + 32768) >> 16) - 128;
          blues[to] = (-11059 * red - 21709 * green + 32768 * blue + 32767) >> 16;
          reds[to] = (32768 * red - 27439 * green - 5329 * blue + 32767) >> 16;
        }
      }
      for (let v = 0; v < factor; v++) {
        for (let h = 0; h < factor; h++) {
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) block[y * 8 + x] = ys[(v * 8 + y) * side + h * 8 + x] ?? 0;
          encodeBlock(writer, block, first);
        }
      }
      for (let channel = 0; channel < 2; channel++) {
        const plane = channel === 0 ? blues : reds;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            if (factor === 1) block[y * 8 + x] = plane[y * 8 + x] ?? 0;
            else {
              const at = y * 32 + x * 2;
              // The bias alternates so the halves do not all round one way.
              block[y * 8 + x] = ((plane[at] ?? 0) + (plane[at + 1] ?? 0) + (plane[at + 16] ?? 0) + (plane[at + 17] ?? 0) + 1 + (x & 1)) >> 2;
            }
          }
        }
        encodeBlock(writer, block, channel === 0 ? second : third);
      }
    }
  }
  // The last byte is completed with ones.
  if (writer.held > 0) writer.put((1 << (8 - writer.held)) - 1, 8 - writer.held);
  out.byte(255);
  out.byte(217);
  return out.done();
}
