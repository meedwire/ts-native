// The orientation of an EXIF block, and the turn or mirror it asks for.
import { createImage, type Image } from "./image.ts";

/** The data of an APP1 segment. 1..8, or undefined when it is not EXIF or says nothing. */
export function readOrientation(data: Uint8Array): number | undefined {
  // "Exif\0\0", then a TIFF header in either byte order.
  if (data[0] !== 69 || data[1] !== 120 || data[2] !== 105 || data[3] !== 102 || data[4] !== 0) return undefined;
  const tiff = 6, isLittle = data[tiff] === 73;
  if (!isLittle && data[tiff] !== 77) return undefined;
  const short = (at: number): number => isLittle ? (data[at] ?? 0) + (data[at + 1] ?? 0) * 256 : (data[at] ?? 0) * 256 + (data[at + 1] ?? 0);
  const long = (at: number): number => isLittle ? short(at) + short(at + 2) * 65536 : short(at) * 65536 + short(at + 2);
  const directory = tiff + long(tiff + 4);
  if (directory + 2 > data.length) return undefined;
  const entries = short(directory);
  for (let i = 0; i < entries; i++) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > data.length) break;
    if (short(entry) !== 0x0112) continue;
    const value = short(entry + 8);
    return value >= 1 && value <= 8 ? value : undefined;
  }
  return undefined;
}

/** The image as it is meant to be seen: 1 is as stored, 5 to 8 swap width and height. */
export function orient(image: Image, orientation: number): Image {
  if (orientation <= 1 || orientation > 8) return image;
  const width = image.width, height = image.height, isSwapped = orientation >= 5;
  const outWidth = isSwapped ? height : width, outHeight = isSwapped ? width : height;
  const turned = createImage(outWidth, outHeight);
  const from = new Uint32Array(image.pixels.buffer, image.pixels.byteOffset, width * height);
  const to = new Uint32Array(turned.pixels.buffer);
  const flipX = orientation === 2 || orientation === 3 || orientation === 7 || orientation === 8;
  const flipY = orientation === 3 || orientation === 4 || orientation === 6 || orientation === 7;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      // Where the pixel (x, y) of the result was stored.
      const a = isSwapped ? y : x, b = isSwapped ? x : y;
      const sourceX = flipX ? width - 1 - a : a, sourceY = flipY ? height - 1 - b : b;
      to[y * outWidth + x] = from[sourceY * width + sourceX] ?? 0;
    }
  }
  return turned;
}
