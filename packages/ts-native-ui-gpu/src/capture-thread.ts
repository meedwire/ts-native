// The JPEG of a picture that the GPU left in raw memory. It runs in another thread (`window-capture.ts`): here the address is all it gets.
import { Buffer } from "native:buffer";
import { mem } from "native:mem";
import { encodeJpeg } from "@meedwire/native-image";

/** ROW: bytes from a line to the next one. WIDTH and HEIGHT: of the JPEG. SHRINK: how many px of each side make one of it. BLUE: the blue comes first. */
export interface RawPicture { address: number; row: number; width: number; height: number; shrink: number; blue: boolean; quality: number }

export function jpegOf({ address, row, width, height, shrink, blue, quality }: RawPicture): string {
  const pixels = new Uint8Array(width * height * 4), share = shrink * shrink;
  for (let y = 0, out = 0; y < height; y++) {
    const top = y * shrink, bottom = top + shrink;
    for (let x = 0; x < width; x++, out += 4) {
      // Each px of the window counts for the part of it that is inside this one.
      const left = x * shrink, right = left + shrink;
      let first = 0, green = 0, last = 0;
      for (let down = Math.floor(top); down < bottom - 0.001; down++) {
        const tall = Math.min(down + 1, bottom) - Math.max(down, top), line = down * row;
        for (let across = Math.floor(left); across < right - 0.001; across++) {
          // The colors come multiplied by the alpha. Where the page is open there is white.
          const part = (Math.min(across + 1, right) - Math.max(across, left)) * tall, texel = mem.readU32(address, line + across * 4), open = 255 - (texel >>> 24);
          first += ((texel & 255) + open) * part;
          green += (((texel >> 8) & 255) + open) * part;
          last += (((texel >> 16) & 255) + open) * part;
        }
      }
      pixels[out] = Math.min(255, Math.round((blue ? last : first) / share));
      pixels[out + 1] = Math.min(255, Math.round(green / share));
      pixels[out + 2] = Math.min(255, Math.round((blue ? first : last) / share));
      pixels[out + 3] = 255;
    }
  }
  return "data:image/jpeg;base64," + Buffer.from(encodeJpeg({ width, height, pixels }, quality)).toString("base64");
}
