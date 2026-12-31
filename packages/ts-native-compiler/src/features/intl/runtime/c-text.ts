import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";

/** The text of a C string of up to `most` bytes; "" for a null pointer. */
export function __ntsc_intl_c_text(address: ptr, most: number): string {
  if (mem.addr(address) === 0) return "";
  let size = 0;
  while (size < most && mem.readU8(address, size) !== 0) size += 1;
  return size === 0 ? "" : __ntsc_string_from_bytes_native(mem.addr(address), size);
}
