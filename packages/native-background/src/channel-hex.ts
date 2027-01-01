import "native:string";
import { mem } from "native:mem";

export const DIGEST_BYTES = 32;
const DIGITS = "0123456789abcdef";

export function hex(at: number): string {
  let text = "";
  for (let i = 0; i < DIGEST_BYTES; i++) text += DIGITS.charAt(mem.readU8(at, i) >> 4) + DIGITS.charAt(mem.readU8(at, i) & 15);
  return text;
}
