/** One character of UTF-8 at a time, by the rules of the web: what is not UTF-8 is cut where the decoder of Node cuts it. */
import { mem } from "native:mem";

/** How many bytes the last call took. */
let __ntsc_buffer_point_size = 0;

export function __ntsc_buffer_point_bytes(): number {
  return __ntsc_buffer_point_size;
}

/** The code point at `at`, or -1 for bytes that are not UTF-8 (`__ntsc_buffer_point_bytes` says how many go together). */
export function __ntsc_buffer_utf8_point(address: number, at: number, size: number): number {
  const lead = mem.readU8(address, at);
  __ntsc_buffer_point_size = 1;
  if (lead < 0x80) return lead;
  const more = lead >= 0xc2 && lead <= 0xdf ? 1 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xf0 && lead <= 0xf4 ? 3 : 0;
  if (more === 0) return -1;
  let point = lead & (63 >> more);
  for (let index = 1; index <= more; index++) {
    const byte = at + index < size ? mem.readU8(address, at + index) : 0;
    const low = index > 1 ? 0x80 : lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
    const high = index > 1 ? 0xbf : lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
    if (byte < low || byte > high) return -1;
    point = (point << 6) | (byte & 63);
    __ntsc_buffer_point_size = index + 1;
  }
  return point;
}
