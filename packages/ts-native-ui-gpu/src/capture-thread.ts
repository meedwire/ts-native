// The JPEG of a picture that the GPU left in raw memory. It runs in another thread (`window-capture.ts`): here the address is all it gets.
import { Buffer } from "native:buffer";
import { mem } from "native:mem";
import { encodeJpeg } from "@meedwire/native-image";

/** ROW: bytes from a line to the next one. The pixels are opaque, with the red first. */
export interface RawPicture { address: number; row: number; width: number; height: number; quality: number }

export function jpegOf({ address, row, width, height, quality }: RawPicture): string {
  const line = width * 4, pixels = new Uint8Array(line * height), to = mem.bytes(pixels);
  for (let y = 0; y < height; y++) mem.copy(mem.addr(to) + y * line, address + y * row, line);
  return "data:image/jpeg;base64," + Buffer.from(encodeJpeg({ width, height, pixels }, quality)).toString("base64");
}
