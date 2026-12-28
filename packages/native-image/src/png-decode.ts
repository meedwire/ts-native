// PNG (ISO/IEC 15948): every colour type and bit depth, Adam7 and tRNS. 16 bits become 8 by keeping the high byte.
// Gamma and colour profile chunks are not applied: the samples come out as they are stored.
import { crc32 } from "./checksum.ts";
import { checkSize, createImage, imageError, words, type Image } from "./image.ts";
import { inflateZlib } from "./inflate.ts";

const IHDR = 0x49484452, PLTE = 0x504c5445, TRNS = 0x74524e53, IDAT = 0x49444154, IEND = 0x49454e44;
const PASS_X: readonly number[] = [0, 4, 0, 2, 0, 1, 0], PASS_Y: readonly number[] = [0, 0, 4, 0, 2, 0, 1];
const STEP_X: readonly number[] = [8, 8, 4, 4, 2, 2, 1], STEP_Y: readonly number[] = [8, 8, 8, 4, 4, 2, 2];

export const PNG_SIGNATURE: readonly number[] = [137, 80, 78, 71, 13, 10, 26, 10];

function u32(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) * 16777216 + (bytes[at + 1] ?? 0) * 65536 + (bytes[at + 2] ?? 0) * 256 + (bytes[at + 3] ?? 0);
}

interface Header {
  width: number;
  height: number;
  depth: number;
  colorType: number;
  interlace: number;
  channels: number;
}

interface Colors {
  /** RGBA of each palette entry. */
  palette: Uint8Array;
  entries: number;
  /** The sample that is transparent, in gray (first) or RGB; -1 without tRNS. */
  keyRed: number;
  keyGreen: number;
  keyBlue: number;
}

function readHeader(bytes: Uint8Array, at: number, length: number, maxPixels: number): Header {
  if (length !== 13) throw imageError("PNG: invalid IHDR");
  const width = u32(bytes, at), height = u32(bytes, at + 4), depth = bytes[at + 8] ?? 0, colorType = bytes[at + 9] ?? 0;
  checkSize(width, height, maxPixels);
  const channels = colorType === 0 || colorType === 3 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
  const low = depth === 1 || depth === 2 || depth === 4;
  const isDepth = depth === 8 || (depth === 16 && colorType !== 3) || (low && (colorType === 0 || colorType === 3));
  if (channels === 0 || !isDepth) throw imageError(`PNG: invalid colour type ${colorType} with depth ${depth}`);
  if (bytes[at + 10] !== 0 || bytes[at + 11] !== 0) throw imageError("PNG: unknown compression or filter method");
  const interlace = bytes[at + 12] ?? 0;
  if (interlace > 1) throw imageError("PNG: unknown interlace method");
  return { width, height, depth, colorType, interlace, channels };
}

/**
 * Undoes the filter of each row of one pass, in place; a row is its filter byte and `rowBytes` bytes. It goes channel
 * by channel, so the neighbours to the left stay in locals instead of being read again from the array.
 */
function unfilter(data: Uint8Array, start: number, rowBytes: number, rows: number, step: number): void {
  for (let row = 0; row < rows; row++) {
    const line = start + row * (rowBytes + 1), filter = data[line] ?? 0, from = line + 1, up = from - rowBytes - 1;
    const end = from + rowBytes, isFirst = row === 0;
    if (filter > 4) throw imageError(`PNG: unknown filter ${filter}`);
    if (filter === 0 || (filter === 2 && isFirst)) continue;
    if (filter === 2) {
      for (let at = from, above = up; at < end; at++, above++) data[at] = (data[at] ?? 0) + (data[above] ?? 0);
      continue;
    }
    for (let channel = 0; channel < step; channel++) {
      let left = 0, corner = 0;
      if (filter === 1) {
        for (let at = from + channel; at < end; at += step) {
          left = ((data[at] ?? 0) + left) & 255;
          data[at] = left;
        }
      } else if (filter === 3) {
        for (let at = from + channel; at < end; at += step) {
          const above: number = isFirst ? 0 : data[at - rowBytes - 1] ?? 0;
          left = ((data[at] ?? 0) + ((left + above) >> 1)) & 255;
          data[at] = left;
        }
      } else {
        for (let at = from + channel; at < end; at += step) {
          const above: number = isFirst ? 0 : data[at - rowBytes - 1] ?? 0;
          const toLeft = Math.abs(above - corner), toAbove = Math.abs(left - corner), toCorner = Math.abs(left + above - corner - corner);
          const guess = toLeft <= toAbove && toLeft <= toCorner ? left : toAbove <= toCorner ? above : corner;
          left = ((data[at] ?? 0) + guess) & 255;
          data[at] = left;
          corner = above;
        }
      }
    }
  }
}

/** One unfiltered row of `width` pixels into `pixels`, at `out`, `stride` bytes from one pixel to the next. */
function expandRow(data: Uint8Array, from: number, width: number, header: Header, colors: Colors, image: Uint32Array, pixels: Uint8Array, out: number, stride: number): void {
  const depth = header.depth, colorType = header.colorType;
  if (depth === 8 && colorType === 6 && stride === 4) {
    pixels.set(data.subarray(from, from + width * 4), out);
    return;
  }
  const keyRed = colors.keyRed, keyGreen = colors.keyGreen, keyBlue = colors.keyBlue;
  if (depth === 8 && colorType === 2) {
    const isKeyed = keyRed >= 0, key = keyRed + keyGreen * 256 + keyBlue * 65536;
    for (let x = 0, at = from, to = out >> 2; x < width; x++, at += 3, to += stride >> 2) {
      const color: number = (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8) | ((data[at + 2] ?? 0) << 16);
      image[to] = isKeyed && color === key ? color : color + 0xff000000;
    }
    return;
  }
  const wide = depth === 16 ? 2 : 1;
  const sample = (index: number): number => {
    if (depth === 8) return data[from + index] ?? 0;
    if (depth === 16) return (data[from + index * 2] ?? 0) * 256 + (data[from + index * 2 + 1] ?? 0);
    const bit = index * depth;
    return ((data[from + (bit >> 3)] ?? 0) >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  // Low depths of gray spread over 0..255; 16 bits keep the high byte.
  const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  const down = (wide - 1) * 8;
  const channels = header.channels;
  for (let x = 0; x < width; x++) {
    const to = out + x * stride, first = sample(x * channels);
    let red = 0, green = 0, blue = 0, alpha = 255;
    if (colorType === 3) {
      if (first >= colors.entries) throw imageError("PNG: palette index outside the palette");
      red = colors.palette[first * 4] ?? 0;
      green = colors.palette[first * 4 + 1] ?? 0;
      blue = colors.palette[first * 4 + 2] ?? 0;
      alpha = colors.palette[first * 4 + 3] ?? 0;
    } else if (colorType === 0 || colorType === 4) {
      red = (first >> down) * scale;
      green = red;
      blue = red;
      if (colorType === 4) alpha = sample(x * 2 + 1) >> down;
      else if (first === keyRed) alpha = 0;
    } else {
      const second = sample(x * channels + 1), third = sample(x * channels + 2);
      red = first >> down;
      green = second >> down;
      blue = third >> down;
      if (colorType === 6) alpha = sample(x * 4 + 3) >> down;
      else if (first === keyRed && second === keyGreen && third === keyBlue) alpha = 0;
    }
    pixels[to] = red;
    pixels[to + 1] = green;
    pixels[to + 2] = blue;
    pixels[to + 3] = alpha;
  }
}

function readPalette(bytes: Uint8Array, at: number, length: number, colors: Colors): void {
  if (length % 3 !== 0 || length === 0 || length > 768) throw imageError("PNG: invalid PLTE");
  colors.entries = length / 3;
  for (let i = 0; i < colors.entries; i++) {
    colors.palette[i * 4] = bytes[at + i * 3] ?? 0;
    colors.palette[i * 4 + 1] = bytes[at + i * 3 + 1] ?? 0;
    colors.palette[i * 4 + 2] = bytes[at + i * 3 + 2] ?? 0;
    colors.palette[i * 4 + 3] = 255;
  }
}

function readTransparency(bytes: Uint8Array, at: number, length: number, header: Header, colors: Colors): void {
  const colorType = header.colorType;
  if (colorType === 3) {
    if (length > colors.entries) throw imageError("PNG: tRNS longer than the palette");
    for (let i = 0; i < length; i++) colors.palette[i * 4 + 3] = bytes[at + i] ?? 0;
    return;
  }
  if ((colorType === 0 && length !== 2) || (colorType === 2 && length !== 6) || (colorType !== 0 && colorType !== 2)) {
    throw imageError("PNG: invalid tRNS");
  }
  const mask = header.depth === 16 ? 0xffff : (1 << header.depth) - 1;
  const word = (i: number): number => ((bytes[at + i] ?? 0) * 256 + (bytes[at + i + 1] ?? 0)) & mask;
  colors.keyRed = word(0);
  if (colorType === 2) {
    colors.keyGreen = word(2);
    colors.keyBlue = word(4);
  }
}

export function decodePng(bytes: Uint8Array, maxPixels: number): Image {
  let header: Header | undefined;
  const colors: Colors = { palette: new Uint8Array(1024), entries: 0, keyRed: -1, keyGreen: -1, keyBlue: -1 };
  const parts: Uint8Array[] = [];
  let compressed = 0, at = 8, isEnded = false;
  while (!isEnded) {
    if (at + 12 > bytes.length) throw imageError("PNG: truncated file");
    const length = u32(bytes, at), type = u32(bytes, at + 4), data = at + 8;
    if (length > bytes.length - data - 4) throw imageError("PNG: truncated chunk");
    // A chunk whose name starts with an upper case letter cannot be skipped.
    const isCritical = (type & 0x20000000) === 0;
    if ((isCritical || type === TRNS) && crc32(bytes, at + 4, data + length) !== u32(bytes, data + length)) {
      throw imageError("PNG: wrong chunk CRC");
    }
    if ((header === undefined) !== (type === IHDR)) throw imageError("PNG: IHDR must come first and once");
    if (type === IHDR) header = readHeader(bytes, data, length, maxPixels);
    else if (type === PLTE) readPalette(bytes, data, length, colors);
    else if (type === TRNS && header !== undefined) readTransparency(bytes, data, length, header, colors);
    else if (type === IDAT) {
      parts.push(bytes.subarray(data, data + length));
      compressed += length;
    } else if (type === IEND) isEnded = true;
    else if (isCritical) throw imageError("PNG: unknown critical chunk");
    at = data + length + 4;
  }
  if (header === undefined || parts.length === 0) throw imageError("PNG: no image data");
  if (header.colorType === 3 && colors.entries === 0) throw imageError("PNG: palette image without PLTE");

  const packed = new Uint8Array(compressed);
  let filled = 0;
  for (const part of parts) {
    packed.set(part, filled);
    filled += part.length;
  }

  const width = header.width, height = header.height, bitsPerPixel = header.depth * header.channels;
  const passes = header.interlace === 1 ? 7 : 1;
  const passWidth = (pass: number): number => passes === 1 ? width : Math.ceil((width - (PASS_X[pass] ?? 0)) / (STEP_X[pass] ?? 1));
  const passHeight = (pass: number): number => passes === 1 ? height : Math.ceil((height - (PASS_Y[pass] ?? 0)) / (STEP_Y[pass] ?? 1));
  let size = 0;
  for (let pass = 0; pass < passes; pass++) {
    const columns = passWidth(pass), rows = passHeight(pass);
    if (columns > 0 && rows > 0) size += rows * (1 + Math.ceil(columns * bitsPerPixel / 8));
  }
  const data = new Uint8Array(size);
  inflateZlib(packed, data);

  const image = createImage(width, height), whole = words(image.pixels);
  const step = Math.max(1, bitsPerPixel >> 3);
  let start = 0;
  for (let pass = 0; pass < passes; pass++) {
    const columns = passWidth(pass), rows = passHeight(pass);
    if (columns <= 0 || rows <= 0) continue;
    const rowBytes = Math.ceil(columns * bitsPerPixel / 8);
    unfilter(data, start, rowBytes, rows, step);
    const x = passes === 1 ? 0 : PASS_X[pass] ?? 0, y = passes === 1 ? 0 : PASS_Y[pass] ?? 0;
    const stepX = passes === 1 ? 1 : STEP_X[pass] ?? 1, stepY = passes === 1 ? 1 : STEP_Y[pass] ?? 1;
    for (let row = 0; row < rows; row++) {
      const out = ((y + row * stepY) * width + x) * 4;
      expandRow(data, start + row * (rowBytes + 1) + 1, columns, header, colors, whole, image.pixels, out, stepX * 4);
    }
    start += rows * (rowBytes + 1);
  }
  return image;
}
