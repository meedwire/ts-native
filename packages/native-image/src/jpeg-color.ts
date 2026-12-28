// From component planes to RGBA: the triangle ("fancy") upsampling of libjpeg (jdsample.c) and its fixed point
// YCbCr conversion (jdcolor.c), so the pixels are the ones djpeg gives.
import { zeroTable } from "./jpeg-tables.ts";

export interface Plane {
  samples: Uint8Array;
  /** Bytes from a row to the next. */
  stride: number;
  /** The samples that are the image: the rest of the plane fills the last blocks. */
  width: number;
  height: number;
  /** How many pixels of the image one sample covers, across and down. */
  across: number;
  down: number;
}

/** One row of the plane at the width of the image. `row` is a row of the image. */
function upsampleRow(plane: Plane, row: number, width: number, out: number[]): void {
  const samples = plane.samples, across = plane.across, down = plane.down, columns = plane.width;
  const near = Math.floor(row / down), start = near * plane.stride;
  // libjpeg only smooths a factor of two, and only across when there are more than two samples.
  const smoothAcross = across === 2 && down <= 2 && columns > 2, smoothDown = down === 2 && (across === 1 || smoothAcross);
  let far = near;
  if (smoothDown) far = row % 2 === 0 ? Math.max(0, near - 1) : Math.min(plane.height - 1, near + 1);
  const other = far * plane.stride;
  if (smoothAcross && smoothDown) {
    let last = 0, current = (samples[start] ?? 0) * 3 + (samples[other] ?? 0);
    for (let x = 0; x < columns; x++) {
      const next: number = x + 1 < columns ? (samples[start + x + 1] ?? 0) * 3 + (samples[other + x + 1] ?? 0) : current;
      const left: number = x === 0 ? current : last;
      out[x * 2] = (current * 3 + left + 8) >> 4;
      out[x * 2 + 1] = (current * 3 + next + 7) >> 4;
      last = current;
      current = next;
    }
  } else if (smoothAcross) {
    for (let x = 0; x < columns; x++) {
      const here: number = (samples[start + x] ?? 0) * 3;
      out[x * 2] = x === 0 ? samples[start] ?? 0 : (here + (samples[start + x - 1] ?? 0) + 1) >> 2;
      out[x * 2 + 1] = x === columns - 1 ? samples[start + x] ?? 0 : (here + (samples[start + x + 1] ?? 0) + 2) >> 2;
    }
  } else if (smoothDown) {
    const bias = row % 2 === 0 ? 1 : 2;
    for (let x = 0; x < columns; x++) out[x] = ((samples[start + x] ?? 0) * 3 + (samples[other + x] ?? 0) + bias) >> 2;
  } else {
    for (let x = 0; x < width; x++) out[x] = samples[start + Math.floor(x / across)] ?? 0;
  }
}

interface ColorTables {
  redByCr: number[];
  blueByCb: number[];
  greenByCr: number[];
  greenByCb: number[];
}

function colorTables(): ColorTables {
  const tables: ColorTables = { redByCr: [], blueByCb: [], greenByCr: [], greenByCb: [] };
  for (let i = 0; i < 256; i++) {
    const x = i - 128;
    tables.redByCr.push((91881 * x + 32768) >> 16);
    tables.blueByCb.push((116130 * x + 32768) >> 16);
    tables.greenByCr.push(-46802 * x);
    tables.greenByCb.push(-22554 * x + 32768);
  }
  return tables;
}

/** `pixels` is one word per pixel, RGBA from the low byte. */
export function planesToRgba(planes: Plane[], isRgb: boolean, width: number, height: number, pixels: Uint32Array): void {
  const [first, second, third] = planes;
  if (first === undefined) return;
  // Working rows as number[], which is written and read faster than a typed array. A row has room for the whole last
  // pair of an odd width.
  const a = zeroTable(width + 8), b = zeroTable(width + 8), c = zeroTable(width + 8);
  const tables = colorTables();
  const redByCr = tables.redByCr, blueByCb = tables.blueByCb, greenByCr = tables.greenByCr, greenByCb = tables.greenByCb;
  for (let row = 0; row < height; row++) {
    const out = row * width;
    // The first plane is the largest one in nearly every file: then its samples are read where they are.
    const isWhole = first.across === 1 && first.down === 1, samples = first.samples, start = row * first.stride;
    if (!isWhole) upsampleRow(first, row, width, a);
    if (second === undefined || third === undefined) {
      for (let x = 0; x < width; x++) {
        const y: number = isWhole ? samples[start + x] ?? 0 : a[x] ?? 0;
        pixels[out + x] = 0xff000000 + y * 0x010101;
      }
      continue;
    }
    upsampleRow(second, row, width, b);
    upsampleRow(third, row, width, c);
    for (let x = 0; x < width; x++) {
      const y: number = isWhole ? samples[start + x] ?? 0 : a[x] ?? 0;
      const cb: number = b[x] ?? 0, cr: number = c[x] ?? 0;
      let red = y, green = cb, blue = cr;
      if (!isRgb) {
        red = y + (redByCr[cr] ?? 0);
        green = y + (((greenByCb[cb] ?? 0) + (greenByCr[cr] ?? 0)) >> 16);
        blue = y + (blueByCb[cb] ?? 0);
        red = red < 0 ? 0 : red > 255 ? 255 : red;
        green = green < 0 ? 0 : green > 255 ? 255 : green;
        blue = blue < 0 ? 0 : blue > 255 ? 255 : blue;
      }
      pixels[out + x] = 0xff000000 + red + green * 256 + blue * 65536;
    }
  }
}
