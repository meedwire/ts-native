import { imageError, MOST_PIXELS, type Image } from "./image.ts";
import { decodeJpeg } from "./jpeg-decode.ts";
import { decodePng, PNG_SIGNATURE } from "./png-decode.ts";

export type { Image } from "./image.ts";
export { encodeJpeg, type JpegEncodeOptions } from "./jpeg-encode.ts";
export { encodePng } from "./png-encode.ts";
export { crop, resize } from "./transform.ts";

export interface DecodeOptions {
  /** An image with more pixels is refused before anything is allocated. */
  maxPixels?: number;
  /** A JPEG with an EXIF orientation comes out upright, as a browser shows it; `false` gives the pixels as stored. */
  applyOrientation?: boolean;
}

/** PNG or JPEG to RGBA. Anything else, truncated or invalid, throws. */
export function decodeImage(bytes: Uint8Array, options: DecodeOptions = {}): Image {
  const maxPixels = options.maxPixels ?? MOST_PIXELS;
  const own = new Uint8Array(bytes.length);
  own.set(bytes);
  bytes = own;
  if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return decodePng(bytes, maxPixels);
  if (bytes[0] === 255 && bytes[1] === 216) return decodeJpeg(bytes, { maxPixels, applyOrientation: options.applyOrientation ?? true });
  throw imageError("not a PNG or a JPEG");
}
