/** Hex <-> raw buffers for the native:crypto fixtures; only native:ffi/mem, no library code. */
import "native:string";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { stringFromCharCode } from "native:string";

const kernelLibc = foreign.lib("c");
const kernelMalloc = kernelLibc.fn<(size: usize) => ptr>("malloc");
export const releaseBuffer = kernelLibc.fn<(address: ptr) => void>("free");
const HEX_DIGITS = "0123456789abcdef";

/** At least one byte so a zero-length input still has an address. */
export function buffer(length: number): ptr {
  const address = kernelMalloc(length > 0 ? length : 1);
  if (address === 0) throw new Error("NATIVE_CRYPTO_OOM");
  mem.fill(address, 0, length > 0 ? length : 1);
  return address;
}

export function fromHexBuffer(text: string): ptr {
  const address = buffer(text.length / 2);
  for (let i = 0; i < text.length; i = i + 2) {
    let value = 0;
    for (let j = 0; j < 2; j++) {
      const c = text.byteAt(i + j);
      value = value * 16 + (c >= 97 ? c - 87 : c - 48);
    }
    mem.writeU8(address, i / 2, value);
  }
  return address;
}

export function toHex(address: ptr, length: number): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    const octet = mem.readU8(address, i);
    result += stringFromCharCode(HEX_DIGITS.byteAt(octet >>> 4));
    result += stringFromCharCode(HEX_DIGITS.byteAt(octet & 15));
  }
  return result;
}
