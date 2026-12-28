// resize: per axis, the average of the covered area when it shrinks and bilinear (pixel centers aligned) when it grows,
// with integer weights and with colour weighted by alpha, so transparent pixels do not bleed into the edges.
import { checkImage, checkSize, createImage, imageError, MOST_PIXELS, words, type Image } from "./image.ts";

/** For each destination position, the first source one, how many, and their weights, which add up to `total`. */
interface Axis {
  first: number[];
  count: number[];
  offset: number[];
  weights: number[];
  total: number;
}

function axis(from: number, to: number): Axis {
  const made: Axis = { first: [], count: [], offset: [], weights: [], total: to <= from ? from : to * 2 };
  for (let i = 0; i < to; i++) {
    made.offset.push(made.weights.length);
    if (to <= from) {
      // Source pixel j covers [j*to, (j+1)*to] and destination i covers [i*from, (i+1)*from].
      const start = i * from, end = start + from, first = Math.floor(start / to);
      let count = 0;
      for (let j = first; j * to < end; j++) {
        made.weights.push(Math.min(end, (j + 1) * to) - Math.max(start, j * to));
        count += 1;
      }
      made.first.push(first);
      made.count.push(count);
    } else {
      // The center of destination i, in units of 1 / (2 * to) of a source pixel.
      const position = Math.max(0, Math.min((from - 1) * to * 2, (i * 2 + 1) * from - to));
      const first = Math.floor(position / (to * 2)), rest = position - first * to * 2;
      made.first.push(first);
      made.weights.push(to * 2 - rest);
      if (rest > 0) made.weights.push(rest);
      made.count.push(rest > 0 ? 2 : 1);
    }
  }
  return made;
}

export function resize(image: Image, width: number, height: number): Image {
  checkImage(image);
  checkSize(width, height, MOST_PIXELS);
  const across = axis(image.width, width), down = axis(image.height, height);
  const result = createImage(width, height), source = words(image.pixels), pixels = result.pixels;
  const rowSize = width * 4;
  // One source row brought to the new width (colour times alpha, then alpha), and the sums of a destination row.
  const line: number[] = [], sums: number[] = [];
  for (let i = 0; i < rowSize; i++) {
    line.push(0);
    sums.push(0);
  }
  let held = -1;
  const scale = across.total * down.total;
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < rowSize; i++) sums[i] = 0;
    const firstRow = down.first[y] ?? 0, rows = down.count[y] ?? 0, at = down.offset[y] ?? 0;
    for (let k = 0; k < rows; k++) {
      const row = firstRow + k, weight = down.weights[at + k] ?? 0;
      if (row !== held) {
        held = row;
        const base = row * image.width;
        for (let x = 0; x < width; x++) {
          const first = across.first[x] ?? 0, count = across.count[x] ?? 0, from = across.offset[x] ?? 0;
          let red = 0, green = 0, blue = 0, alpha = 0;
          for (let j = 0; j < count; j++) {
            const color: number = source[base + first + j] ?? 0, share = across.weights[from + j] ?? 0;
            const opacity = ((color >>> 24) & 255) * share;
            red += (color & 255) * opacity;
            green += ((color >> 8) & 255) * opacity;
            blue += ((color >> 16) & 255) * opacity;
            alpha += opacity;
          }
          line[x * 4] = red;
          line[x * 4 + 1] = green;
          line[x * 4 + 2] = blue;
          line[x * 4 + 3] = alpha;
        }
      }
      for (let i = 0; i < rowSize; i++) sums[i] = (sums[i] ?? 0) + (line[i] ?? 0) * weight;
    }
    const out = y * rowSize;
    for (let x = 0; x < rowSize; x += 4) {
      const alpha = sums[x + 3] ?? 0;
      if (alpha === 0) continue;
      pixels[out + x] = Math.round((sums[x] ?? 0) / alpha);
      pixels[out + x + 1] = Math.round((sums[x + 1] ?? 0) / alpha);
      pixels[out + x + 2] = Math.round((sums[x + 2] ?? 0) / alpha);
      pixels[out + x + 3] = Math.round(alpha / scale);
    }
  }
  return result;
}

/** The rectangle must lie inside the image. */
export function crop(image: Image, x: number, y: number, width: number, height: number): Image {
  checkImage(image);
  checkSize(width, height, MOST_PIXELS);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + width > image.width || y + height > image.height) {
    throw imageError(`the rectangle ${width}x${height} at ${x},${y} is not inside ${image.width}x${image.height}`);
  }
  const result = createImage(width, height);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4;
    result.pixels.set(image.pixels.subarray(from, from + width * 4), row * width * 4);
  }
  return result;
}
