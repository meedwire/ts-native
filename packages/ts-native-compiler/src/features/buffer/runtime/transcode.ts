/**
 * `transcode` of native:buffer, woven only when a source imports it: the bytes of a text from one encoding to another, as Node does with ICU.
 * What the target does not have becomes `?`, except the characters nobody sees (a zero-width space, a byte order mark), which disappear.
 */
import { mem } from "native:mem";
import { __ntsc_buffer_Buffer, __ntsc_buffer_from_native } from "native:buffer";
import { __ntsc_buffer_bytes_address } from "./address.ts";
import { __ntsc_buffer_point_bytes, __ntsc_buffer_utf8_point } from "./utf8.ts";

/** 1 ascii, 2 latin1, 3 utf8, 4 utf16le. */
function __ntsc_transcode_kind(encoding: string): number {
  const name = encoding.toLowerCase();
  if (name === "ascii") return 1;
  if (name === "latin1" || name === "binary") return 2;
  if (name === "utf8" || name === "utf-8") return 3;
  return name === "utf16le" || name === "utf-16le" || name === "ucs2" || name === "ucs-2" ? 4 : 0;
}

function __ntsc_transcode_error(name: string, number: number): Error {
  return Object.assign(new Error("Unable to transcode Buffer [" + name + "]"), { code: name, errno: number });
}

/** The characters ICU leaves out instead of writing `?`: pairs of first and last. */
const __NTSC_TRANSCODE_UNSEEN = [0xad, 0xad, 0x34f, 0x34f, 0x61c, 0x61c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180f, 0x200b, 0x200f, 0x202a, 0x202e, 0x2060, 0x206f,
  0x3164, 0x3164, 0xfe00, 0xfe0f, 0xfeff, 0xfeff, 0xffa0, 0xffa0, 0xfff0, 0xfff8, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a, 0xe0000, 0xe0fff];

function __ntsc_transcode_unseen(point: number): boolean {
  for (let at = 0; at < __NTSC_TRANSCODE_UNSEEN.length; at += 2) if (point >= __NTSC_TRANSCODE_UNSEEN[at]! && point <= __NTSC_TRANSCODE_UNSEEN[at + 1]!) return true;
  return false;
}

/** Writes `point` in the encoding `kind` and says where the next one goes. */
function __ntsc_transcode_write(to: number, at: number, point: number, kind: number): number {
  if (kind <= 2) {
    if (point >= 128 && (kind === 1 || point >= 256)) {
      if (__ntsc_transcode_unseen(point)) return at;
      mem.writeU8(to, at, 63);
    } else mem.writeU8(to, at, point);
    return at + 1;
  }
  if (kind === 4) {
    const unit = point < 0x10000 ? point : 0xd7c0 + (point >> 10);
    mem.writeU8(to, at, unit & 255);
    mem.writeU8(to, at + 1, unit >> 8);
    if (point < 0x10000) return at + 2;
    mem.writeU8(to, at + 2, point & 255);
    mem.writeU8(to, at + 3, 0xdc | ((point >> 8) & 3));
    return at + 4;
  }
  if (point < 0x80) {
    mem.writeU8(to, at, point);
    return at + 1;
  }
  const more = point < 0x800 ? 1 : point < 0x10000 ? 2 : 3;
  mem.writeU8(to, at, ((0xff00 >> (more + 1)) & 0xff) | (point >> (6 * more)));
  for (let index = 1; index <= more; index++) mem.writeU8(to, at + index, 0x80 | ((point >> (6 * (more - index))) & 63));
  return at + 1 + more;
}

export function __ntsc_buffer_transcode(source: Uint8Array, fromEnc: string, toEnc: string): __ntsc_buffer_Buffer {
  const size = source.byteLength, from = __ntsc_buffer_bytes_address(source);
  if (size === 0) return __ntsc_buffer_from_native(0, 0);
  const reads = __ntsc_transcode_kind(fromEnc), writes = __ntsc_transcode_kind(toEnc);
  if (reads === 0 || writes === 0) throw __ntsc_transcode_error("U_ILLEGAL_ARGUMENT_ERROR", 1);
  // Between the two encodings of Unicode, what is not text is an error; to the others, it is a `?`.
  const strict = (reads === 3 && writes === 4) || (reads === 4 && writes === 3);
  if (strict && size === 1 && reads === 4) throw __ntsc_transcode_error("U_INVALID_CHAR_FOUND", 10);
  const out = new Uint8Array(size * 3 + 4), to = __ntsc_buffer_bytes_address(out);
  let at = 0, length = 0;
  while (at < size) {
    let point = mem.readU8(from, at), took = 1;
    if (reads === 1 && writes !== 4) point = point < 128 ? point : -1;
    else if (reads === 3) {
      point = __ntsc_buffer_utf8_point(from, at, size);
      took = __ntsc_buffer_point_bytes();
    } else if (reads === 4) {
      if (at + 1 === size) {
        // Half of a unit: only from this encoding to itself is it seen.
        if (writes === 4) length = __ntsc_transcode_write(to, length, 0xfffd, 4);
        break;
      }
      point |= mem.readU8(from, at + 1) << 8;
      took = 2;
      if (point >= 0xd800 && point <= 0xdfff) {
        const low = point < 0xdc00 && at + 3 < size ? mem.readU8(from, at + 2) | (mem.readU8(from, at + 3) << 8) : 0;
        const pair = low >= 0xdc00 && low <= 0xdfff;
        // A first half and one byte more at the end are one mistake, not two.
        took = pair ? 4 : point < 0xdc00 && at + 3 === size ? 3 : 2;
        point = pair ? 0x10000 + ((point - 0xd800) << 10) + (low - 0xdc00) : -1;
      }
    }
    if (point < 0 && strict) throw __ntsc_transcode_error("U_INVALID_CHAR_FOUND", 10);
    length = __ntsc_transcode_write(to, length, point < 0 ? 0xfffd : point, writes);
    at += took;
  }
  return __ntsc_buffer_from_native(to, length);
}

export { __ntsc_buffer_transcode as transcode };
