// JPEG (ITU-T T.81), Huffman coded, 8 bits: baseline, extended sequential and progressive, gray, YCbCr and RGB, any
// sampling factors that divide the largest one, restart markers. Refused: arithmetic coding, lossless, 12 bits, CMYK.
import { checkSize, createImage, imageError, type Image } from "./image.ts";
import { orient, readOrientation } from "./exif.ts";
import { BitReader, HuffmanTable } from "./jpeg-bits.ts";
import { planesToRgba, type Plane } from "./jpeg-color.ts";
import { inverseDct } from "./jpeg-idct.ts";
import { ZIGZAG, zeroTable } from "./jpeg-tables.ts";

/** A progressive file sends a few scans; thousands of them would only be there to make the decoder work. */
const MOST_SCANS = 256;

interface Component {
  id: number;
  across: number;
  down: number;
  /** Which quantization table. */
  table: number;
  /** The blocks that hold the image, and those of whole MCUs, which the planes and coefficients have. */
  columns: number;
  rows: number;
  stride: number;
  lines: number;
  samples: Uint8Array;
  /** Every coefficient of every block, in natural order; progressive only. */
  coefficients: Int16Array;
  quantization: number[];
  /** Set by the first scan of the component. */
  isScanned: boolean;
  /** The DC of the block before, which the next one is told apart from. */
  dc: number;
}

interface Frame {
  width: number;
  height: number;
  isProgressive: boolean;
  acrossMost: number;
  downMost: number;
  mcuColumns: number;
  mcuRows: number;
  components: Component[];
}

interface Scan {
  components: Component[];
  /** The tables of each component, when the scan uses them. */
  dc: (HuffmanTable | undefined)[];
  ac: (HuffmanTable | undefined)[];
  /** The band of coefficients and the bit of the successive approximation. */
  from: number;
  to: number;
  high: number;
  low: number;
  /** Blocks still to skip: an end of band run. */
  skip: number;
}

interface Tables {
  quantization: (number[] | undefined)[];
  dc: (HuffmanTable | undefined)[];
  ac: (HuffmanTable | undefined)[];
  restartInterval: number;
}

export interface JpegOptions {
  maxPixels: number;
  applyOrientation: boolean;
}

function word(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) * 256 + (bytes[at + 1] ?? 0);
}

function readQuantization(bytes: Uint8Array, at: number, end: number, tables: Tables): void {
  while (at < end) {
    const info = bytes[at] ?? 0, isWide = info >> 4, id = info & 15, size = isWide === 0 ? 64 : 128;
    if (isWide > 1 || id > 3 || at + 1 + size > end) throw imageError("JPEG: invalid quantization table");
    const table = zeroTable(64);
    for (let i = 0; i < 64; i++) table[ZIGZAG[i] ?? 0] = isWide === 0 ? bytes[at + 1 + i] ?? 0 : word(bytes, at + 1 + i * 2);
    tables.quantization[id] = table;
    at += 1 + size;
  }
}

function readHuffman(bytes: Uint8Array, at: number, end: number, tables: Tables): void {
  while (at < end) {
    const info = bytes[at] ?? 0, kind = info >> 4, id = info & 15;
    if (kind > 1 || id > 3 || at + 17 > end) throw imageError("JPEG: invalid Huffman table");
    let total = 0;
    for (let i = 0; i < 16; i++) total += bytes[at + 1 + i] ?? 0;
    if (total > 256 || at + 17 + total > end) throw imageError("JPEG: invalid Huffman table");
    const table = new HuffmanTable(bytes, at + 1, total);
    if (kind === 0) tables.dc[id] = table;
    else tables.ac[id] = table;
    at += 17 + total;
  }
}

function readFrame(bytes: Uint8Array, at: number, end: number, isProgressive: boolean, maxPixels: number): Frame {
  const count = bytes[at + 5] ?? 0;
  if (at + 6 + count * 3 !== end) throw imageError("JPEG: invalid frame header");
  if (bytes[at] !== 8) throw imageError("JPEG: only 8 bits per sample");
  const height = word(bytes, at + 1), width = word(bytes, at + 3);
  if (count !== 1 && count !== 3) throw imageError(`JPEG: ${count} components are not supported (gray, YCbCr and RGB are)`);
  checkSize(width, height, maxPixels);
  let acrossMost = 1, downMost = 1;
  for (let i = 0; i < count; i++) {
    const factors = bytes[at + 7 + i * 3] ?? 0, across = factors >> 4, down = factors & 15;
    if (across < 1 || across > 4 || down < 1 || down > 4) throw imageError("JPEG: invalid sampling factor");
    acrossMost = Math.max(acrossMost, across);
    downMost = Math.max(downMost, down);
  }
  const mcuColumns = Math.ceil(width / (8 * acrossMost)), mcuRows = Math.ceil(height / (8 * downMost));
  const components: Component[] = [];
  for (let i = 0; i < count; i++) {
    const factors = bytes[at + 7 + i * 3] ?? 0, table = bytes[at + 8 + i * 3] ?? 0;
    // A single component is never interleaved, whatever factors it declares.
    const across = count === 1 ? acrossMost : factors >> 4, down = count === 1 ? downMost : factors & 15;
    if (acrossMost % across !== 0 || downMost % down !== 0) throw imageError("JPEG: unsupported sampling factors");
    if (table > 3) throw imageError("JPEG: invalid quantization table id");
    const own = count === 1 ? 1 : across, ownDown = count === 1 ? 1 : down;
    const mcus = count === 1 ? Math.ceil(width / 8) : mcuColumns, mcuLines = count === 1 ? Math.ceil(height / 8) : mcuRows;
    const stride = mcus * own, lines = mcuLines * ownDown;
    components.push({
      id: bytes[at + 6 + i * 3] ?? 0,
      across: count === 1 ? 1 : across,
      down: count === 1 ? 1 : down,
      table,
      columns: Math.ceil(Math.ceil(width * across / acrossMost) / 8),
      rows: Math.ceil(Math.ceil(height * down / downMost) / 8),
      stride,
      lines,
      samples: new Uint8Array(stride * lines * 64),
      coefficients: new Int16Array(isProgressive ? stride * lines * 64 : 0),
      quantization: zeroTable(64),
      isScanned: false,
      dc: 0,
    });
  }
  return {
    width,
    height,
    isProgressive,
    acrossMost: count === 1 ? 1 : acrossMost,
    downMost: count === 1 ? 1 : downMost,
    mcuColumns: count === 1 ? Math.ceil(width / 8) : mcuColumns,
    mcuRows: count === 1 ? Math.ceil(height / 8) : mcuRows,
    components,
  };
}

function readScan(bytes: Uint8Array, at: number, end: number, frame: Frame, tables: Tables): Scan {
  const count = bytes[at] ?? 0;
  if (count < 1 || count > frame.components.length || at + 4 + count * 2 !== end) throw imageError("JPEG: invalid scan header");
  const from = bytes[end - 3] ?? 0, to = bytes[end - 2] ?? 0, bits = bytes[end - 1] ?? 0, high = bits >> 4, low = bits & 15;
  if (frame.isProgressive) {
    if (to > 63 || from > to || (from === 0 && to !== 0) || (from > 0 && count !== 1) || low > 13 || (high !== 0 && high !== low + 1)) {
      throw imageError("JPEG: invalid progressive scan");
    }
  } else if (from !== 0 || to !== 63 || bits !== 0) throw imageError("JPEG: invalid sequential scan");
  const scan: Scan = { components: [], dc: [], ac: [], from, to, high, low, skip: 0 };
  for (let i = 0; i < count; i++) {
    const id = bytes[at + 1 + i * 2] ?? 0, selectors = bytes[at + 2 + i * 2] ?? 0;
    const component = frame.components.find((one) => one.id === id);
    if (component === undefined || scan.components.includes(component)) throw imageError("JPEG: invalid component in a scan");
    const dc = tables.dc[selectors >> 4], ac = tables.ac[selectors & 15], quantization = tables.quantization[component.table];
    const needsDc = from === 0 && high === 0, needsAc = to > 0;
    if ((needsDc && dc === undefined) || (needsAc && ac === undefined)) throw imageError("JPEG: a scan asks for a missing Huffman table");
    if (quantization === undefined) throw imageError("JPEG: missing quantization table");
    // The table in force at the component's first scan is the one it keeps.
    if (!component.isScanned) component.quantization = quantization;
    component.isScanned = true;
    component.dc = 0;
    scan.components.push(component);
    scan.dc.push(dc);
    scan.ac.push(ac);
  }
  return scan;
}

/** One block of a sequential scan: its coefficients dequantized into `block`. */
function sequentialBlock(reader: BitReader, component: Component, dc: HuffmanTable, ac: HuffmanTable, block: number[]): void {
  const quantization = component.quantization;
  for (let i = 0; i < 64; i++) block[i] = 0;
  const size = reader.decode(dc);
  if (size > 15) throw imageError("JPEG: invalid DC size");
  component.dc += reader.signed(size);
  block[0] = component.dc * (quantization[0] ?? 0);
  for (let k = 1; k < 64; k++) {
    const symbol = reader.decode(ac), run = symbol >> 4, bits = symbol & 15;
    if (bits === 0) {
      if (run !== 15) break;
      k += 15;
      continue;
    }
    k += run;
    if (k > 63) throw imageError("JPEG: coefficient past the end of a block");
    const at = ZIGZAG[k] ?? 0;
    block[at] = reader.signed(bits) * (quantization[at] ?? 0);
  }
}

/** A bit more of a coefficient that is already not zero. */
function refine(reader: BitReader, coefficients: Int16Array, at: number, bit: number): void {
  const value = coefficients[at] ?? 0;
  if (reader.receive(1) === 1 && (value & bit) === 0) coefficients[at] = value > 0 ? value + bit : value - bit;
}

/** One block of a progressive scan (G.1.2): the coefficients from `base` on get the band and bit of the scan. */
function progressiveBlock(reader: BitReader, scan: Scan, index: number, component: Component, base: number): void {
  const coefficients = component.coefficients, low = scan.low, bit = 1 << low;
  if (scan.from === 0) {
    if (scan.high !== 0) {
      if (reader.receive(1) === 1) coefficients[base] = (coefficients[base] ?? 0) | bit;
      return;
    }
    const table = scan.dc[index];
    if (table === undefined) return;
    const size = reader.decode(table);
    if (size > 15) throw imageError("JPEG: invalid DC size");
    component.dc += reader.signed(size);
    coefficients[base] = component.dc * bit;
    return;
  }
  const table = scan.ac[index];
  if (table === undefined) return;
  const to = scan.to;
  let k = scan.from;
  if (scan.high === 0) {
    if (scan.skip > 0) {
      scan.skip -= 1;
      return;
    }
    for (; k <= to; k++) {
      const symbol = reader.decode(table), run = symbol >> 4, size = symbol & 15;
      if (size === 0) {
        if (run !== 15) {
          scan.skip = (1 << run) + reader.receive(run) - 1;
          return;
        }
        k += 15;
        continue;
      }
      k += run;
      if (k > to) throw imageError("JPEG: coefficient past the end of its band");
      coefficients[base + (ZIGZAG[k] ?? 0)] = reader.signed(size) * bit;
    }
    return;
  }
  if (scan.skip === 0) {
    for (; k <= to; k++) {
      const symbol = reader.decode(table), size = symbol & 15;
      let run = symbol >> 4, value = 0;
      if (size === 0) {
        if (run !== 15) {
          scan.skip = (1 << run) + reader.receive(run);
          break;
        }
      } else {
        if (size !== 1) throw imageError("JPEG: invalid refinement");
        value = reader.receive(1) === 1 ? bit : -bit;
      }
      // The run counts coefficients still zero; those that are not zero get their bit on the way.
      for (; k <= to; k++) {
        const at = base + (ZIGZAG[k] ?? 0);
        if ((coefficients[at] ?? 0) !== 0) refine(reader, coefficients, at, bit);
        else {
          if (run === 0) break;
          run -= 1;
        }
      }
      if (value !== 0) {
        if (k > to) throw imageError("JPEG: coefficient past the end of its band");
        coefficients[base + (ZIGZAG[k] ?? 0)] = value;
      }
    }
  }
  if (scan.skip > 0) {
    for (; k <= to; k++) {
      const at = base + (ZIGZAG[k] ?? 0);
      if ((coefficients[at] ?? 0) !== 0) refine(reader, coefficients, at, bit);
    }
    scan.skip -= 1;
  }
}

/** Reads the entropy coded data of one scan and returns where the next marker is. */
function decodeScan(bytes: Uint8Array, at: number, frame: Frame, scan: Scan, restartInterval: number): number {
  const reader = new BitReader(bytes, at);
  const block = zeroTable(64), work = zeroTable(64);
  const components = scan.components, isAlone = components.length === 1;
  const first = components[0];
  if (first === undefined) return at;
  // A scan of one component goes block by block over the image; more than one go MCU by MCU.
  const columns = isAlone ? first.columns : frame.mcuColumns, rows = isAlone ? first.rows : frame.mcuRows;
  let left = restartInterval, marker = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (restartInterval !== 0) {
        if (left === 0) {
          reader.restart(marker);
          marker = (marker + 1) & 7;
          left = restartInterval;
          scan.skip = 0;
          for (const component of components) component.dc = 0;
        }
        left -= 1;
      }
      for (let index = 0; index < components.length; index++) {
        const component = components[index];
        if (component === undefined) continue;
        const wide = isAlone ? 1 : component.across, tall = isAlone ? 1 : component.down;
        const stride = component.stride;
        for (let v = 0; v < tall; v++) {
          for (let h = 0; h < wide; h++) {
            const x = column * wide + h, y = row * tall + v;
            if (frame.isProgressive) progressiveBlock(reader, scan, index, component, (y * stride + x) * 64);
            else {
              const dc = scan.dc[index], ac = scan.ac[index];
              if (dc === undefined || ac === undefined) continue;
              sequentialBlock(reader, component, dc, ac, block);
              inverseDct(block, work, component.samples, (y * stride * 8 + x) * 8, stride * 8);
            }
          }
        }
      }
      reader.check();
    }
  }
  let next = reader.at;
  while (next < bytes.length && !(bytes[next] === 255 && bytes[next + 1] !== 0 && bytes[next + 1] !== 255)) next += 1;
  return next;
}

/** After the last scan of a progressive file: the coefficients become samples. */
function finishProgressive(frame: Frame): void {
  const block = zeroTable(64), work = zeroTable(64);
  for (const component of frame.components) {
    const coefficients = component.coefficients, quantization = component.quantization, stride = component.stride;
    for (let y = 0; y < component.lines; y++) {
      for (let x = 0; x < stride; x++) {
        const base = (y * stride + x) * 64;
        for (let i = 0; i < 64; i++) block[i] = (coefficients[base + i] ?? 0) * (quantization[i] ?? 0);
        inverseDct(block, work, component.samples, (y * stride * 8 + x) * 8, stride * 8);
      }
    }
  }
}

function toImage(frame: Frame, isRgb: boolean): Image {
  const image = createImage(frame.width, frame.height);
  const planes: Plane[] = frame.components.map((component) => ({
    samples: component.samples,
    stride: component.stride * 8,
    width: Math.ceil(frame.width * component.across / frame.acrossMost),
    height: Math.ceil(frame.height * component.down / frame.downMost),
    across: frame.acrossMost / component.across,
    down: frame.downMost / component.down,
  }));
  planesToRgba(planes, isRgb, frame.width, frame.height, new Uint32Array(image.pixels.buffer));
  return image;
}

export function decodeJpeg(bytes: Uint8Array, options: JpegOptions): Image {
  const tables: Tables = { quantization: [undefined, undefined, undefined, undefined], dc: [undefined, undefined, undefined, undefined], ac: [undefined, undefined, undefined, undefined], restartInterval: 0 };
  let frame: Frame | undefined;
  let at = 2, scans = 0, orientation = 1, hasJfif = false, adobeTransform = -1;
  for (;;) {
    if (bytes[at] !== 255) throw imageError(at >= bytes.length ? "JPEG: truncated file" : "JPEG: a marker was expected");
    while (bytes[at] === 255) at += 1;
    const marker = bytes[at] ?? 0;
    at += 1;
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const length = word(bytes, at), data = at + 2, end = at + length;
    if (length < 2 || end > bytes.length) throw imageError("JPEG: truncated file");
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame !== undefined) throw imageError("JPEG: more than one frame");
      frame = readFrame(bytes, data, end, marker === 0xc2, options.maxPixels);
    } else if (marker === 0xc4) readHuffman(bytes, data, end, tables);
    else if (marker >= 0xc0 && marker <= 0xcf) throw imageError("JPEG: arithmetic, lossless and hierarchical files are not supported");
    else if (marker === 0xdb) readQuantization(bytes, data, end, tables);
    else if (marker === 0xdd) tables.restartInterval = word(bytes, data);
    else if (marker === 0xe0 && bytes[data] === 74 && bytes[data + 1] === 70) hasJfif = true;
    else if (marker === 0xe1) orientation = readOrientation(bytes.subarray(data, end)) ?? orientation;
    else if (marker === 0xee && length >= 14 && bytes[data] === 65) adobeTransform = bytes[data + 11] ?? -1;
    else if (marker === 0xda) {
      if (frame === undefined) throw imageError("JPEG: a scan before the frame");
      scans += 1;
      if (scans > MOST_SCANS) throw imageError("JPEG: too many scans");
      at = decodeScan(bytes, end, frame, readScan(bytes, data, end, frame, tables), tables.restartInterval);
      continue;
    }
    at = end;
  }
  if (frame === undefined || scans === 0) throw imageError("JPEG: no image data");
  if (frame.components.some((component) => !component.isScanned)) throw imageError("JPEG: a component has no scan");
  if (frame.isProgressive) finishProgressive(frame);
  // Three components are YCbCr unless the file says they are RGB.
  const ids = frame.components.map((component) => component.id);
  const isRgb = frame.components.length === 3 && !hasJfif && (adobeTransform === 0 || (adobeTransform < 0 && ids[0] === 82 && ids[1] === 71 && ids[2] === 66));
  const image = toImage(frame, isRgb);
  return options.applyOrientation ? orient(image, orientation) : image;
}
