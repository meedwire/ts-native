/** RGBA, 8 bits per channel, rows from the top, `width * height * 4` bytes, alpha not premultiplied. */
export interface Image {
  width: number;
  height: number;
  pixels: Uint8Array;
}

/** The default of `maxPixels`: 64 megapixels is 256 MiB of RGBA. */
export const MOST_PIXELS = 1 << 26;

export function imageError(message: string): Error {
  return new Error(`native-image: ${message}`);
}

/** Before any allocation: a header is a few bytes and can ask for gigabytes. */
export function checkSize(width: number, height: number, maxPixels: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw imageError(`invalid size ${width}x${height}`);
  if (width > maxPixels / height) throw imageError(`${width}x${height} is over the limit of ${maxPixels} pixels`);
}

export function checkImage(image: Image): void {
  checkSize(image.width, image.height, MOST_PIXELS);
  if (image.pixels.length !== image.width * image.height * 4) throw imageError("pixels must hold width * height * 4 bytes");
}

/**
 * One word per pixel, RGBA from the low byte (every target of ts-native is little endian): one access instead of four.
 * Pixels that do not start on a word are copied first, so this is for reading what the caller gave.
 */
export function words(pixels: Uint8Array): Uint32Array {
  let aligned = pixels;
  if (pixels.byteOffset % 4 !== 0) {
    aligned = new Uint8Array(pixels.length);
    aligned.set(pixels);
  }
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.length >> 2);
}

export function createImage(width: number, height: number): Image {
  return { width, height, pixels: new Uint8Array(width * height * 4) };
}
