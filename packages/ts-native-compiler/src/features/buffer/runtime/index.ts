/**
 * native:buffer — Node's Buffer: a Uint8Array subclass (the typed array runtime
 * of features/typedarray) with Node's statics, encodings (utf8, latin1/binary,
 * ascii, hex, base64, base64url, utf16le/ucs2), string writes, search,
 * comparison and the read/write integer and float methods with Node's range
 * errors. `slice` is a view, as in Node. Strings are UTF-8 bytes (the ts-native
 * contract): utf8 is a copy of a string's bytes, decoding replaces invalid
 * sequences with U+FFFD like the WHATWG decoder.
 *
 * Top-level names carry the __ntsc_buffer_ prefix and are exported as Node's.
 * Not yet: BigInt reads/writes, Blob, File, transcode.
 */
import { mem } from "native:mem";
import {
  __ntsc_array_push_native,
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_out_native,
} from "native:ts";
import { __ntsc_errors_received } from "native:errors";
import { __ntsc_string_from_point, __ntsc_string_well_formed_utf8 } from "native:string";

type __NtscBufferEncoding = "utf8" | "latin1" | "ascii" | "hex" | "base64" | "base64url" | "utf16le";

interface __NtscTypedInternals {
  __ntsc_address: number;
}

interface __NtscMemoryInternals {
  byteLength: number;
  __ntsc_address: number;
  __ntsc_memory: string;
}

export function __ntsc_buffer_address(view: Uint8Array): number {
  return (view as unknown as __NtscTypedInternals).__ntsc_address;
}

// --- errors ------------------------------------------------------------------------

function __ntsc_buffer_with_code<T extends Error>(error: T, code: string): T {
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

function __ntsc_buffer_arg_type(name: string, expected: string, value: unknown): TypeError {
  return __ntsc_buffer_with_code(new TypeError("The \"" + name + "\" argument must be " + expected + ". Received " + __ntsc_errors_received(value)), "ERR_INVALID_ARG_TYPE");
}

function __ntsc_buffer_out_of_range(name: string, range: string, value: number): RangeError {
  return __ntsc_buffer_with_code(new RangeError("The value of \"" + name + "\" is out of range. It must be " + range + ". Received " + value), "ERR_OUT_OF_RANGE");
}

function __ntsc_buffer_bounds(name: string): RangeError {
  const message = name.byteLength > 0 ? "\"" + name + "\" is outside of buffer bounds" : "Attempt to access memory outside buffer bounds";
  return __ntsc_buffer_with_code(new RangeError(message), "ERR_BUFFER_OUT_OF_BOUNDS");
}

// --- encodings ---------------------------------------------------------------------

function __ntsc_buffer_normalize_encoding(encoding: string | undefined): __NtscBufferEncoding | null {
  if (encoding === undefined || encoding === null) return "utf8";
  const lower = ("" + encoding).toLowerCase();
  if (lower === "utf8" || lower === "utf-8") return "utf8";
  if (lower === "latin1" || lower === "binary") return "latin1";
  if (lower === "ascii") return "ascii";
  if (lower === "hex") return "hex";
  if (lower === "base64") return "base64";
  if (lower === "base64url") return "base64url";
  if (lower === "utf16le" || lower === "utf-16le" || lower === "ucs2" || lower === "ucs-2") return "utf16le";
  return null;
}

function __ntsc_buffer_encoding(encoding: string | undefined): __NtscBufferEncoding {
  const normalized = __ntsc_buffer_normalize_encoding(encoding);
  if (normalized === null) throw __ntsc_buffer_with_code(new TypeError("Unknown encoding: " + encoding), "ERR_UNKNOWN_ENCODING");
  return normalized;
}

/** The UTF-16 code units of a string (its UTF-8 bytes decoded). */
function __ntsc_buffer_code_units(text: string): number[] {
  const units: number[] = [];
  const address = __ntsc_string_data_address_native(text);
  const length = text.byteLength;
  let index = 0;
  while (index < length) {
    const byte = mem.readU8(address, index);
    let code = byte;
    let size = 1;
    if (byte >= 0xf0 && index + 3 < length) {
      code = ((byte & 7) << 18) | ((mem.readU8(address, index + 1) & 63) << 12) | ((mem.readU8(address, index + 2) & 63) << 6) | (mem.readU8(address, index + 3) & 63);
      size = 4;
    } else if (byte >= 0xe0 && index + 2 < length) {
      code = ((byte & 15) << 12) | ((mem.readU8(address, index + 1) & 63) << 6) | (mem.readU8(address, index + 2) & 63);
      size = 3;
    } else if (byte >= 0xc0 && index + 1 < length) {
      code = ((byte & 31) << 6) | (mem.readU8(address, index + 1) & 63);
      size = 2;
    }
    if (code >= 0x10000) {
      const offset = code - 0x10000;
      __ntsc_array_push_native(units, 0xd800 + (offset >> 10));
      __ntsc_array_push_native(units, 0xdc00 + (offset & 1023));
    } else {
      __ntsc_array_push_native(units, code);
    }
    index += size;
  }
  return units;
}

/** Appends the UTF-8 bytes of a code point. */
function __ntsc_buffer_push_utf8(out: number[], code: number): void {
  if (code < 0x80) {
    __ntsc_array_push_native(out, code);
  } else if (code < 0x800) {
    __ntsc_array_push_native(out, 0xc0 | (code >> 6));
    __ntsc_array_push_native(out, 0x80 | (code & 63));
  } else if (code < 0x10000) {
    __ntsc_array_push_native(out, 0xe0 | (code >> 12));
    __ntsc_array_push_native(out, 0x80 | ((code >> 6) & 63));
    __ntsc_array_push_native(out, 0x80 | (code & 63));
  } else {
    __ntsc_array_push_native(out, 0xf0 | (code >> 18));
    __ntsc_array_push_native(out, 0x80 | ((code >> 12) & 63));
    __ntsc_array_push_native(out, 0x80 | ((code >> 6) & 63));
    __ntsc_array_push_native(out, 0x80 | (code & 63));
  }
}

/** A string from UTF-8 bytes held in a number array. */
function __ntsc_buffer_string_from_list(bytes: number[]): string {
  if (bytes.length === 0) return "";
  const scratch = new Uint8Array(bytes.length);
  const address = __ntsc_buffer_address(scratch);
  let index = 0;
  while (index < bytes.length) {
    mem.writeU8(address, index, bytes[index]!);
    index += 1;
  }
  return __ntsc_string_from_bytes_native(address, bytes.length);
}

/** UTF-8 decoding; each maximal invalid subpart becomes U+FFFD (WHATWG), by native:string's one copy. */
function __ntsc_buffer_decode_utf8(address: number, start: number, end: number): string {
  return __ntsc_string_well_formed_utf8(__ntsc_string_from_bytes_native(address + start, end - start));
}

const __NTSC_BUFFER_HEX = "0123456789abcdef";
const __NTSC_BUFFER_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const __NTSC_BUFFER_BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function __ntsc_buffer_base64_value(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 71;
  if (code >= 48 && code <= 57) return code + 4;
  if (code === 43 || code === 45) return 62;
  if (code === 47 || code === 95) return 63;
  return -1;
}

function __ntsc_buffer_hex_value(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

/** The bytes a string encodes to. */
function __ntsc_buffer_encode(text: string, encoding: __NtscBufferEncoding): number[] {
  const out: number[] = [];
  if (encoding === "utf8") {
    const address = __ntsc_string_data_address_native(__ntsc_string_out_native(text));
    let index = 0;
    while (index < text.byteLength) {
      __ntsc_array_push_native(out, mem.readU8(address, index));
      index += 1;
    }
    return out;
  }
  if (encoding === "latin1" || encoding === "ascii") {
    const units = __ntsc_buffer_code_units(text);
    let index = 0;
    while (index < units.length) {
      __ntsc_array_push_native(out, units[index]! & 255);
      index += 1;
    }
    return out;
  }
  if (encoding === "utf16le") {
    const units = __ntsc_buffer_code_units(text);
    let index = 0;
    while (index < units.length) {
      __ntsc_array_push_native(out, units[index]! & 255);
      __ntsc_array_push_native(out, units[index]! >> 8);
      index += 1;
    }
    return out;
  }
  if (encoding === "hex") {
    let index = 0;
    while (index + 1 < text.byteLength) {
      const high = __ntsc_buffer_hex_value(text.byteAt(index));
      const low = __ntsc_buffer_hex_value(text.byteAt(index + 1));
      if (high < 0 || low < 0) break;
      __ntsc_array_push_native(out, high * 16 + low);
      index += 2;
    }
    return out;
  }
  // base64 / base64url: both alphabets, whitespace and invalid characters skipped, '=' ends.
  let bits = 0;
  let count = 0;
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    index += 1;
    if (code === 61) break;
    const value = __ntsc_buffer_base64_value(code);
    if (value < 0) continue;
    bits = (bits << 6) | value;
    count += 6;
    if (count >= 8) {
      count -= 8;
      __ntsc_array_push_native(out, (bits >> count) & 255);
    }
  }
  return out;
}

/** The text of bytes in an encoding. */
function __ntsc_buffer_decode(address: number, start: number, end: number, encoding: __NtscBufferEncoding): string {
  if (end <= start) return "";
  if (encoding === "utf8") return __ntsc_buffer_decode_utf8(address, start, end);
  const out: number[] = [];
  if (encoding === "latin1" || encoding === "ascii") {
    let index = start;
    while (index < end) {
      const byte = mem.readU8(address, index);
      __ntsc_buffer_push_utf8(out, encoding === "ascii" ? byte & 127 : byte);
      index += 1;
    }
    return __ntsc_buffer_string_from_list(out);
  }
  if (encoding === "utf16le") {
    let text = "";
    let index = start;
    while (index + 1 < end) {
      const unit = mem.readU8(address, index) | (mem.readU8(address, index + 1) << 8);
      index += 2;
      if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < end) {
        const next = mem.readU8(address, index) | (mem.readU8(address, index + 1) << 8);
        if (next >= 0xdc00 && next <= 0xdfff) {
          index += 2;
          __ntsc_buffer_push_utf8(out, 0x10000 + ((unit - 0xd800) << 10) + (next - 0xdc00));
          continue;
        }
      }
      if (unit < 0xd800 || unit > 0xdfff) {
        __ntsc_buffer_push_utf8(out, unit);
        continue;
      }
      text = text + __ntsc_buffer_string_from_list(out) + __ntsc_string_from_point(unit);
      out.length = 0;
    }
    return text + __ntsc_buffer_string_from_list(out);
  }
  if (encoding === "hex") {
    let index = start;
    while (index < end) {
      const byte = mem.readU8(address, index);
      __ntsc_array_push_native(out, __NTSC_BUFFER_HEX.byteAt(byte >> 4));
      __ntsc_array_push_native(out, __NTSC_BUFFER_HEX.byteAt(byte & 15));
      index += 1;
    }
    return __ntsc_buffer_string_from_list(out);
  }
  const alphabet = encoding === "base64url" ? __NTSC_BUFFER_BASE64URL : __NTSC_BUFFER_BASE64;
  let index = start;
  while (index < end) {
    const a = mem.readU8(address, index);
    const hasB = index + 1 < end;
    const hasC = index + 2 < end;
    const b = hasB ? mem.readU8(address, index + 1) : 0;
    const c = hasC ? mem.readU8(address, index + 2) : 0;
    const triple = (a << 16) | (b << 8) | c;
    __ntsc_array_push_native(out, alphabet.byteAt((triple >> 18) & 63));
    __ntsc_array_push_native(out, alphabet.byteAt((triple >> 12) & 63));
    if (hasB) __ntsc_array_push_native(out, alphabet.byteAt((triple >> 6) & 63));
    else if (encoding === "base64") __ntsc_array_push_native(out, 61);
    if (hasC) __ntsc_array_push_native(out, alphabet.byteAt(triple & 63));
    else if (encoding === "base64") __ntsc_array_push_native(out, 61);
    index += 3;
  }
  return __ntsc_buffer_string_from_list(out);
}

function __ntsc_buffer_byte_length_of_string(text: string, encoding: __NtscBufferEncoding): number {
  if (encoding === "utf8") return text.byteLength;
  return __ntsc_buffer_encode(text, encoding).length;
}

// --- Buffer ------------------------------------------------------------------------------

class __ntsc_buffer_Buffer extends Uint8Array {
  constructor(source?: number | ArrayBuffer, byteOffset?: number, length?: number) {
    super(source as unknown as ArrayBuffer, byteOffset, length);
  }

  /** Same-class results of the typed array methods (map, filter, slice copies). */
  __ntsc_like(length: number): __ntsc_buffer_Buffer {
    return new __ntsc_buffer_Buffer(length);
  }

  /** Views (subarray, slice) stay Buffers. */
  __ntsc_view(byteOffset: number, length: number): __ntsc_buffer_Buffer {
    return new __ntsc_buffer_Buffer(this.buffer, byteOffset, length);
  }

  /** Node's buf.slice is a view, like subarray (deprecated alias). */
  slice(start?: number, end?: number): __ntsc_buffer_Buffer {
    return this.subarray(start, end) as __ntsc_buffer_Buffer;
  }

  static poolSize = 8192;

  static alloc(size: number, fill?: string | number | Uint8Array, encoding?: string): __ntsc_buffer_Buffer {
    __ntsc_buffer_check_size(size);
    const buffer = new __ntsc_buffer_Buffer(size);
    if (fill !== undefined && fill !== 0 && size > 0) buffer.fill(fill, 0, size, encoding);
    return buffer;
  }

  static allocUnsafe(size: number): __ntsc_buffer_Buffer {
    __ntsc_buffer_check_size(size);
    return new __ntsc_buffer_Buffer(size);
  }

  static allocUnsafeSlow(size: number): __ntsc_buffer_Buffer {
    __ntsc_buffer_check_size(size);
    return new __ntsc_buffer_Buffer(size);
  }

  static from(value: unknown, encodingOrOffset?: string | number, length?: number): __ntsc_buffer_Buffer {
    if (typeof value === "string") {
      const bytes = __ntsc_buffer_encode(value, __ntsc_buffer_encoding(encodingOrOffset as string | undefined));
      return __ntsc_buffer_from_list(bytes);
    }
    if (value instanceof ArrayBuffer) {
      const offset = encodingOrOffset === undefined ? 0 : (encodingOrOffset as number);
      if (offset > value.byteLength) throw __ntsc_buffer_bounds("offset");
      const count = length === undefined ? value.byteLength - offset : length;
      if (offset + count > value.byteLength) throw __ntsc_buffer_bounds("length");
      return new __ntsc_buffer_Buffer(value, offset, count);
    }
    if (value instanceof Uint8Array) {
      const copy = new __ntsc_buffer_Buffer(value.length);
      copy.set(value);
      return copy;
    }
    if (Array.isArray(value)) {
      const items = value as number[];
      const out = new __ntsc_buffer_Buffer(items.length);
      let index = 0;
      while (index < items.length) {
        out[index] = items[index]!;
        index += 1;
      }
      return out;
    }
    throw __ntsc_buffer_arg_type("first", "of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object", value);
  }

  static isBuffer(value: unknown): boolean {
    return value instanceof __ntsc_buffer_Buffer;
  }

  static isEncoding(encoding: unknown): boolean {
    return typeof encoding === "string" && encoding.byteLength > 0 && __ntsc_buffer_normalize_encoding(encoding) !== null;
  }

  static byteLength(value: string | ArrayBuffer | Uint8Array, encoding?: string): number {
    if (typeof value === "string") return __ntsc_buffer_byte_length_of_string(value, __ntsc_buffer_encoding(encoding));
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (value instanceof Uint8Array) return value.byteLength;
    throw __ntsc_buffer_arg_type("string", "of type string or an instance of Buffer or ArrayBuffer", value);
  }

  static compare(a: Uint8Array, b: Uint8Array): number {
    if (!(a instanceof Uint8Array)) throw __ntsc_buffer_arg_type("buf1", "an instance of Buffer or Uint8Array", a);
    if (!(b instanceof Uint8Array)) throw __ntsc_buffer_arg_type("buf2", "an instance of Buffer or Uint8Array", b);
    return __ntsc_buffer_compare_range(a, 0, a.length, b, 0, b.length);
  }

  static concat(list: readonly Uint8Array[], totalLength?: number): __ntsc_buffer_Buffer {
    if (!Array.isArray(list)) throw __ntsc_buffer_arg_type("list", "an instance of Array", list);
    let total = 0;
    let index = 0;
    while (index < list.length) {
      const item = list[index]!;
      if (!(item instanceof Uint8Array)) throw __ntsc_buffer_arg_type("list[" + index + "]", "an instance of Buffer or Uint8Array", item);
      total += item.length;
      index += 1;
    }
    const size = totalLength === undefined ? total : totalLength;
    const out = new __ntsc_buffer_Buffer(size);
    let offset = 0;
    index = 0;
    while (index < list.length && offset < size) {
      const item = list[index]!;
      const count = item.length < size - offset ? item.length : size - offset;
      if (count > 0) mem.copy(__ntsc_buffer_address(out) + offset, __ntsc_buffer_address(item), count);
      offset += count;
      index += 1;
    }
    return out;
  }

  toString(encoding?: string, start?: number, end?: number): string {
    const from = start === undefined || start < 0 ? 0 : start > this.length ? this.length : Math.floor(start);
    const to = end === undefined || end > this.length ? this.length : end < 0 ? 0 : Math.floor(end);
    return __ntsc_buffer_decode(__ntsc_buffer_address(this), from, to, __ntsc_buffer_encoding(encoding));
  }

  toJSON(): { type: "Buffer"; data: number[] } {
    const data: number[] = [];
    let index = 0;
    while (index < this.length) {
      __ntsc_array_push_native(data, this[index]!);
      index += 1;
    }
    return { type: "Buffer", data: data };
  }

  equals(other: Uint8Array): boolean {
    if (!(other instanceof Uint8Array)) throw __ntsc_buffer_arg_type("otherBuffer", "an instance of Buffer or Uint8Array", other);
    return __ntsc_buffer_compare_range(this, 0, this.length, other, 0, other.length) === 0;
  }

  compare(target: Uint8Array, targetStart?: number, targetEnd?: number, sourceStart?: number, sourceEnd?: number): number {
    const ts0 = targetStart === undefined ? 0 : targetStart;
    const te = targetEnd === undefined ? target.length : targetEnd;
    const ss = sourceStart === undefined ? 0 : sourceStart;
    const se = sourceEnd === undefined ? this.length : sourceEnd;
    if (ts0 < 0 || ts0 > target.length) throw __ntsc_buffer_out_of_range("targetStart", ">= 0 and <= " + target.length, ts0);
    if (te < 0 || te > target.length) throw __ntsc_buffer_out_of_range("targetEnd", ">= 0 and <= " + target.length, te);
    if (ss < 0 || ss > this.length) throw __ntsc_buffer_out_of_range("sourceStart", ">= 0 and <= " + this.length, ss);
    if (se < 0 || se > this.length) throw __ntsc_buffer_out_of_range("sourceEnd", ">= 0 and <= " + this.length, se);
    return __ntsc_buffer_compare_range(this, ss, se, target, ts0, te);
  }

  copy(target: Uint8Array, targetStart?: number, sourceStart?: number, sourceEnd?: number): number {
    const to = targetStart === undefined ? 0 : targetStart;
    const from = sourceStart === undefined ? 0 : sourceStart;
    let end = sourceEnd === undefined ? this.length : sourceEnd;
    if (to < 0) throw __ntsc_buffer_out_of_range("targetStart", ">= 0", to);
    if (from < 0 || from > this.length) throw __ntsc_buffer_out_of_range("sourceStart", ">= 0 && <= " + this.length, from);
    if (end > this.length) end = this.length;
    if (to >= target.length || from >= end) return 0;
    let count = end - from;
    if (count > target.length - to) count = target.length - to;
    target.set(this.subarray(from, from + count), to);
    return count;
  }

  write(text: string, offsetOrEncoding?: number | string, lengthOrEncoding?: number | string, encodingArg?: string): number {
    let offset = 0;
    let length = this.length;
    let encoding: string | undefined = undefined;
    if (typeof offsetOrEncoding === "string") {
      encoding = offsetOrEncoding;
    } else {
      if (offsetOrEncoding !== undefined) offset = offsetOrEncoding;
      if (typeof lengthOrEncoding === "string") encoding = lengthOrEncoding;
      else {
        if (lengthOrEncoding !== undefined) length = lengthOrEncoding;
        encoding = encodingArg;
      }
    }
    if (offset < 0 || offset > this.length) throw __ntsc_buffer_out_of_range("offset", ">= 0 && <= " + this.length, offset);
    const room = this.length - offset;
    if (length > room) length = room;
    const normalized = __ntsc_buffer_encoding(encoding);
    const bytes = __ntsc_buffer_encode(text, normalized);
    let count = bytes.length < length ? bytes.length : length;
    // A utf8 write never splits a character.
    if (normalized === "utf8" && count < bytes.length) {
      while (count > 0 && (bytes[count]! & 0xc0) === 0x80) count -= 1;
    }
    if (normalized === "utf16le" && count % 2 === 1) count -= 1;
    let index = 0;
    while (index < count) {
      this[offset + index] = bytes[index]!;
      index += 1;
    }
    return count;
  }

  fill(value: string | number | Uint8Array, offsetOrEncoding?: number | string, endOrEncoding?: number | string, encodingArg?: string): this {
    let offset = 0;
    let end = this.length;
    let encoding: string | undefined = undefined;
    if (typeof offsetOrEncoding === "string") encoding = offsetOrEncoding;
    else {
      if (offsetOrEncoding !== undefined) offset = offsetOrEncoding;
      if (typeof endOrEncoding === "string") encoding = endOrEncoding;
      else {
        if (endOrEncoding !== undefined) end = endOrEncoding;
        encoding = encodingArg;
      }
    }
    if (offset < 0 || offset > this.length) throw __ntsc_buffer_out_of_range("offset", ">= 0 && <= " + this.length, offset);
    if (end < 0 || end > this.length) throw __ntsc_buffer_out_of_range("end", ">= 0 && <= " + this.length, end);
    if (end <= offset) return this;
    let pattern: number[] = [];
    if (typeof value === "number") {
      pattern = [value & 255];
    } else if (typeof value === "string") {
      pattern = __ntsc_buffer_encode(value, __ntsc_buffer_encoding(encoding));
      if (pattern.length === 0) {
        if (value.byteLength === 0) pattern = [0];
        else throw __ntsc_buffer_with_code(new TypeError("The argument 'value' is invalid. Received '" + value + "'"), "ERR_INVALID_ARG_VALUE");
      }
    } else {
      let index = 0;
      while (index < value.length) {
        __ntsc_array_push_native(pattern, value[index]!);
        index += 1;
      }
      if (pattern.length === 0) pattern = [0];
    }
    let index = offset;
    while (index < end) {
      this[index] = pattern[(index - offset) % pattern.length]!;
      index += 1;
    }
    return this;
  }

  indexOf(value: string | number | Uint8Array, byteOffset?: number | string, encoding?: string): number {
    return __ntsc_buffer_search(this, value, byteOffset, encoding, false);
  }

  lastIndexOf(value: string | number | Uint8Array, byteOffset?: number | string, encoding?: string): number {
    return __ntsc_buffer_search(this, value, byteOffset, encoding, true);
  }

  includes(value: string | number | Uint8Array, byteOffset?: number | string, encoding?: string): boolean {
    return __ntsc_buffer_search(this, value, byteOffset, encoding, false) >= 0;
  }

  swap16(): this {
    if (this.length % 2 !== 0) throw __ntsc_buffer_with_code(new RangeError("Buffer size must be a multiple of 16-bits"), "ERR_INVALID_BUFFER_SIZE");
    let index = 0;
    while (index < this.length) {
      const first = this[index]!;
      this[index] = this[index + 1]!;
      this[index + 1] = first;
      index += 2;
    }
    return this;
  }

  swap32(): this {
    if (this.length % 4 !== 0) throw __ntsc_buffer_with_code(new RangeError("Buffer size must be a multiple of 32-bits"), "ERR_INVALID_BUFFER_SIZE");
    let index = 0;
    while (index < this.length) {
      __ntsc_buffer_reverse(this, index, 4);
      index += 4;
    }
    return this;
  }

  swap64(): this {
    if (this.length % 8 !== 0) throw __ntsc_buffer_with_code(new RangeError("Buffer size must be a multiple of 64-bits"), "ERR_INVALID_BUFFER_SIZE");
    let index = 0;
    while (index < this.length) {
      __ntsc_buffer_reverse(this, index, 8);
      index += 8;
    }
    return this;
  }

  // --- integer and float reads/writes ---

  readUInt8(offset?: number): number {
    return __ntsc_buffer_read_unsigned(this, offset, 1, true);
  }
  readUint8(offset?: number): number {
    return this.readUInt8(offset);
  }
  readInt8(offset?: number): number {
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, 1, true), 1);
  }
  readUInt16LE(offset?: number): number {
    return __ntsc_buffer_read_unsigned(this, offset, 2, true);
  }
  readUint16LE(offset?: number): number {
    return this.readUInt16LE(offset);
  }
  readUInt16BE(offset?: number): number {
    return __ntsc_buffer_read_unsigned(this, offset, 2, false);
  }
  readUint16BE(offset?: number): number {
    return this.readUInt16BE(offset);
  }
  readInt16LE(offset?: number): number {
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, 2, true), 2);
  }
  readInt16BE(offset?: number): number {
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, 2, false), 2);
  }
  readUInt32LE(offset?: number): number {
    return __ntsc_buffer_read_unsigned(this, offset, 4, true);
  }
  readUint32LE(offset?: number): number {
    return this.readUInt32LE(offset);
  }
  readUInt32BE(offset?: number): number {
    return __ntsc_buffer_read_unsigned(this, offset, 4, false);
  }
  readUint32BE(offset?: number): number {
    return this.readUInt32BE(offset);
  }
  readInt32LE(offset?: number): number {
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, 4, true), 4);
  }
  readInt32BE(offset?: number): number {
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, 4, false), 4);
  }
  readUIntLE(offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_read_unsigned(this, offset, byteLength, true);
  }
  readUintLE(offset: number, byteLength: number): number {
    return this.readUIntLE(offset, byteLength);
  }
  readUIntBE(offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_read_unsigned(this, offset, byteLength, false);
  }
  readUintBE(offset: number, byteLength: number): number {
    return this.readUIntBE(offset, byteLength);
  }
  readIntLE(offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, byteLength, true), byteLength);
  }
  readIntBE(offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_signed(__ntsc_buffer_read_unsigned(this, offset, byteLength, false), byteLength);
  }
  readFloatLE(offset?: number): number {
    return __ntsc_buffer_float_view(this, offset, 4).getFloat32(0, true);
  }
  readFloatBE(offset?: number): number {
    return __ntsc_buffer_float_view(this, offset, 4).getFloat32(0, false);
  }
  readDoubleLE(offset?: number): number {
    return __ntsc_buffer_float_view(this, offset, 8).getFloat64(0, true);
  }
  readDoubleBE(offset?: number): number {
    return __ntsc_buffer_float_view(this, offset, 8).getFloat64(0, false);
  }

  writeUInt8(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 1, true, 0, 255);
  }
  writeUint8(value: number, offset?: number): number {
    return this.writeUInt8(value, offset);
  }
  writeInt8(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 1, true, -128, 127);
  }
  writeUInt16LE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 2, true, 0, 65535);
  }
  writeUint16LE(value: number, offset?: number): number {
    return this.writeUInt16LE(value, offset);
  }
  writeUInt16BE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 2, false, 0, 65535);
  }
  writeUint16BE(value: number, offset?: number): number {
    return this.writeUInt16BE(value, offset);
  }
  writeInt16LE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 2, true, -32768, 32767);
  }
  writeInt16BE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 2, false, -32768, 32767);
  }
  writeUInt32LE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 4, true, 0, 4294967295);
  }
  writeUint32LE(value: number, offset?: number): number {
    return this.writeUInt32LE(value, offset);
  }
  writeUInt32BE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 4, false, 0, 4294967295);
  }
  writeUint32BE(value: number, offset?: number): number {
    return this.writeUInt32BE(value, offset);
  }
  writeInt32LE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 4, true, -2147483648, 2147483647);
  }
  writeInt32BE(value: number, offset?: number): number {
    return __ntsc_buffer_write_integer(this, value, offset, 4, false, -2147483648, 2147483647);
  }
  writeUIntLE(value: number, offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_write_integer(this, value, offset, byteLength, true, 0, 2 ** (8 * byteLength) - 1);
  }
  writeUIntBE(value: number, offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    return __ntsc_buffer_write_integer(this, value, offset, byteLength, false, 0, 2 ** (8 * byteLength) - 1);
  }
  writeIntLE(value: number, offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    const limit = 2 ** (8 * byteLength - 1);
    return __ntsc_buffer_write_integer(this, value, offset, byteLength, true, -limit, limit - 1);
  }
  writeIntBE(value: number, offset: number, byteLength: number): number {
    __ntsc_buffer_check_byte_length(byteLength);
    const limit = 2 ** (8 * byteLength - 1);
    return __ntsc_buffer_write_integer(this, value, offset, byteLength, false, -limit, limit - 1);
  }
  writeFloatLE(value: number, offset?: number): number {
    return __ntsc_buffer_write_float(this, value, offset, 4, true);
  }
  writeFloatBE(value: number, offset?: number): number {
    return __ntsc_buffer_write_float(this, value, offset, 4, false);
  }
  writeDoubleLE(value: number, offset?: number): number {
    return __ntsc_buffer_write_float(this, value, offset, 8, true);
  }
  writeDoubleBE(value: number, offset?: number): number {
    return __ntsc_buffer_write_float(this, value, offset, 8, false);
  }
}

function __ntsc_buffer_check_size(size: unknown): void {
  if (typeof size !== "number") throw __ntsc_buffer_arg_type("size", "of type number", size);
  if (!(size >= 0 && size <= 9007199254740991)) throw __ntsc_buffer_out_of_range("size", ">= 0 && <= 9007199254740991", size);
}

function __ntsc_buffer_check_byte_length(byteLength: number): void {
  if (typeof byteLength !== "number" || Math.floor(byteLength) !== byteLength || byteLength < 1 || byteLength > 6) {
    throw __ntsc_buffer_out_of_range("byteLength", ">= 1 and <= 6", byteLength);
  }
}

function __ntsc_buffer_from_list(bytes: number[]): __ntsc_buffer_Buffer {
  const out = new __ntsc_buffer_Buffer(bytes.length);
  const address = __ntsc_buffer_address(out);
  let index = 0;
  while (index < bytes.length) {
    mem.writeU8(address, index, bytes[index]!);
    index += 1;
  }
  return out;
}

function __ntsc_buffer_compare_range(a: Uint8Array, aStart: number, aEnd: number, b: Uint8Array, bStart: number, bEnd: number): number {
  const aLength = aEnd > aStart ? aEnd - aStart : 0;
  const bLength = bEnd > bStart ? bEnd - bStart : 0;
  const length = aLength < bLength ? aLength : bLength;
  const left = __ntsc_buffer_address(a);
  const right = __ntsc_buffer_address(b);
  let index = 0;
  while (index < length) {
    const x = mem.readU8(left, aStart + index);
    const y = mem.readU8(right, bStart + index);
    if (x !== y) return x < y ? -1 : 1;
    index += 1;
  }
  if (aLength === bLength) return 0;
  return aLength < bLength ? -1 : 1;
}

function __ntsc_buffer_reverse(buffer: Uint8Array, start: number, size: number): void {
  let low = start;
  let high = start + size - 1;
  while (low < high) {
    const value = buffer[low]!;
    buffer[low] = buffer[high]!;
    buffer[high] = value;
    low += 1;
    high -= 1;
  }
}

function __ntsc_buffer_check_offset(buffer: Uint8Array, offset: number | undefined, size: number): number {
  const at = offset === undefined ? 0 : offset;
  if (typeof at !== "number") throw __ntsc_buffer_arg_type("offset", "of type number", at);
  if (Math.floor(at) !== at) throw __ntsc_buffer_out_of_range("offset", "an integer", at);
  if (buffer.length - size < 0) throw __ntsc_buffer_bounds("");
  if (at < 0 || at > buffer.length - size) throw __ntsc_buffer_out_of_range("offset", ">= 0 and <= " + (buffer.length - size), at);
  return at;
}

function __ntsc_buffer_read_unsigned(buffer: Uint8Array, offset: number | undefined, size: number, littleEndian: boolean): number {
  const at = __ntsc_buffer_check_offset(buffer, offset, size);
  const address = __ntsc_buffer_address(buffer);
  let value = 0;
  let index = 0;
  while (index < size) {
    value = value * 256 + mem.readU8(address, at + (littleEndian ? size - 1 - index : index));
    index += 1;
  }
  return value;
}

function __ntsc_buffer_signed(value: number, size: number): number {
  const limit = 2 ** (8 * size - 1);
  return value >= limit ? value - 2 * limit : value;
}

function __ntsc_buffer_write_integer(buffer: Uint8Array, value: number, offset: number | undefined, size: number, littleEndian: boolean, min: number, max: number): number {
  const at = __ntsc_buffer_check_offset(buffer, offset, size);
  if (typeof value !== "number" || !(value >= min && value <= max)) {
    const range = size > 4 || min !== 0 && size > 1
      ? ">= " + (min === 0 ? "0" : "-2 ** " + (8 * size - 1)) + " and <= " + (min === 0 ? "2 ** " + 8 * size + " - 1" : "2 ** " + (8 * size - 1) + " - 1")
      : ">= " + min + " and <= " + max;
    throw __ntsc_buffer_out_of_range("value", range, value);
  }
  let rest = Math.floor(value);
  if (rest < 0) rest += 2 ** (8 * size);
  const address = __ntsc_buffer_address(buffer);
  let index = 0;
  while (index < size) {
    const byte = rest % 256;
    mem.writeU8(address, at + (littleEndian ? index : size - 1 - index), byte);
    rest = (rest - byte) / 256;
    index += 1;
  }
  return at + size;
}

function __ntsc_buffer_float_view(buffer: Uint8Array, offset: number | undefined, size: number): DataView {
  const at = __ntsc_buffer_check_offset(buffer, offset, size);
  return new DataView(buffer.buffer, buffer.byteOffset + at, size);
}

function __ntsc_buffer_write_float(buffer: Uint8Array, value: number, offset: number | undefined, size: number, littleEndian: boolean): number {
  const view = __ntsc_buffer_float_view(buffer, offset, size);
  if (size === 4) view.setFloat32(0, value, littleEndian);
  else view.setFloat64(0, value, littleEndian);
  return (offset === undefined ? 0 : offset) + size;
}

function __ntsc_buffer_search(buffer: Uint8Array, value: string | number | Uint8Array, byteOffset: number | string | undefined, encodingArg: string | undefined, last: boolean): number {
  let encoding = encodingArg;
  let offset = last ? buffer.length : 0;
  if (typeof byteOffset === "string") encoding = byteOffset;
  else if (byteOffset !== undefined) offset = byteOffset < 0 ? buffer.length + byteOffset : byteOffset;
  let needle: number[] = [];
  if (typeof value === "number") needle = [value & 255];
  else if (typeof value === "string") needle = __ntsc_buffer_encode(value, __ntsc_buffer_encoding(encoding));
  else if (value instanceof Uint8Array) {
    let index = 0;
    while (index < value.length) {
      __ntsc_array_push_native(needle, value[index]!);
      index += 1;
    }
  } else {
    throw __ntsc_buffer_arg_type("value", "one of type number or string or an instance of Buffer or Uint8Array", value);
  }
  const address = __ntsc_buffer_address(buffer);
  const matchesAt = (at: number): boolean => {
    let index = 0;
    while (index < needle.length) {
      if (mem.readU8(address, at + index) !== needle[index]) return false;
      index += 1;
    }
    return true;
  };
  if (needle.length === 0) return offset > buffer.length ? buffer.length : offset < 0 ? 0 : offset;
  if (last) {
    let at = offset > buffer.length - needle.length ? buffer.length - needle.length : offset;
    while (at >= 0) {
      if (matchesAt(at)) return at;
      at -= 1;
    }
    return -1;
  }
  let at = offset < 0 ? 0 : offset;
  while (at + needle.length <= buffer.length) {
    if (matchesAt(at)) return at;
    at += 1;
  }
  return -1;
}

function __ntsc_buffer_atob(text: string): string {
  const bytes = __ntsc_buffer_encode(text, "base64");
  const out: number[] = [];
  let index = 0;
  while (index < bytes.length) {
    __ntsc_buffer_push_utf8(out, bytes[index]!);
    index += 1;
  }
  return __ntsc_buffer_string_from_list(out);
}

function __ntsc_buffer_btoa(text: string): string {
  const bytes = __ntsc_buffer_encode(text, "latin1");
  return __ntsc_buffer_from_list(bytes).toString("base64");
}

// --- for the other runtimes (net, http) ------------------------------------------------

/** A Buffer with a copy of the raw bytes of a byte string (a string used as a byte queue). */
export function __ntsc_buffer_from_byte_string(bytes: string): __ntsc_buffer_Buffer {
  const out = new __ntsc_buffer_Buffer(bytes.byteLength);
  if (bytes.byteLength > 0) mem.copy(__ntsc_buffer_address(out), __ntsc_string_data_address_native(bytes), bytes.byteLength);
  return out;
}

/** A Buffer with a copy of the `length` raw bytes at native `address` (a received datagram: the one copy). */
export function __ntsc_buffer_from_native(address: number, length: number): __ntsc_buffer_Buffer {
  const out = new __ntsc_buffer_Buffer(length);
  if (length > 0) mem.copy(__ntsc_buffer_address(out), address, length);
  return out;
}

/** A Buffer of `length` bytes that nobody wrote yet, not even with zeros: for a system call that fills it in place. */
export function __ntsc_buffer_unfilled(length: number): __ntsc_buffer_Buffer {
  const memory = new ArrayBuffer(0);
  if (length > 0) {
    const inside = memory as unknown as __NtscMemoryInternals;
    inside.byteLength = length;
    inside.__ntsc_memory = __ntsc_string_from_bytes_native(0, length);
    inside.__ntsc_address = __ntsc_string_data_address_native(inside.__ntsc_memory);
  }
  return new __ntsc_buffer_Buffer(memory);
}

/** The address of the first byte of a view, for a system call that reads it in place (a datagram sent without a copy). */
export function __ntsc_buffer_view_address(view: Uint8Array): number {
  return __ntsc_buffer_address(view);
}

/** The raw bytes of a view as a byte string (not decoded: any byte value is kept). */
export function __ntsc_buffer_byte_string(view: Uint8Array): string {
  if (view.length === 0) return "";
  return __ntsc_string_from_bytes_native(__ntsc_buffer_address(view), view.length);
}

/** The bytes of `data` in `encoding` as a byte string (utf8 strings are already their bytes). */
export function __ntsc_buffer_encode_byte_string(data: string, encoding: string | undefined): string {
  const normalized = __ntsc_buffer_encoding(encoding);
  if (normalized === "utf8") return data;
  return __ntsc_buffer_byte_string(__ntsc_buffer_from_list(__ntsc_buffer_encode(data, normalized)));
}

function __ntsc_buffer_list_range(list: number[], start: number, end: number): number[] {
  const out: number[] = [];
  let index = start;
  while (index < end) {
    __ntsc_array_push_native(out, list[index]!);
    index += 1;
  }
  return out;
}

/**
 * Node's StringDecoder: text of a byte stream in an encoding, keeping an
 * incomplete UTF-8 sequence (or base64 group, or UTF-16 unit) for the next chunk.
 */
class __ntsc_buffer_StringDecoder {
  encoding: string;
  __ntsc_encoding: __NtscBufferEncoding;
  __ntsc_pending: number[];

  constructor(encoding?: string) {
    this.__ntsc_encoding = __ntsc_buffer_encoding(encoding);
    this.encoding = this.__ntsc_encoding;
    this.__ntsc_pending = [];
  }

  /** How many bytes at the end of `bytes` start an incomplete UTF-8 sequence. */
  __ntsc_incomplete_utf8(bytes: number[]): number {
    let back = 1;
    while (back <= 3 && back <= bytes.length) {
      const byte = bytes[bytes.length - back]!;
      if ((byte & 0xc0) !== 0x80) {
        const size = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
        return size > back ? back : 0;
      }
      back += 1;
    }
    return 0;
  }

  write(chunk: Uint8Array | string): string {
    if (typeof chunk === "string") return chunk;
    const bytes = this.__ntsc_pending;
    let index = 0;
    while (index < chunk.length) {
      __ntsc_array_push_native(bytes, chunk[index]!);
      index += 1;
    }
    let keep = 0;
    if (this.__ntsc_encoding === "utf8") keep = this.__ntsc_incomplete_utf8(bytes);
    else if (this.__ntsc_encoding === "utf16le") keep = bytes.length % 2;
    else if (this.__ntsc_encoding === "base64" || this.__ntsc_encoding === "base64url") keep = bytes.length % 3;
    const ready = __ntsc_buffer_from_list(__ntsc_buffer_list_range(bytes, 0, bytes.length - keep));
    this.__ntsc_pending = __ntsc_buffer_list_range(bytes, bytes.length - keep, bytes.length);
    return ready.toString(this.__ntsc_encoding);
  }

  end(chunk?: Uint8Array | string): string {
    let text = chunk === undefined ? "" : this.write(chunk);
    if (this.__ntsc_pending.length > 0) {
      text = text + __ntsc_buffer_from_list(this.__ntsc_pending).toString(this.__ntsc_encoding);
      this.__ntsc_pending = [];
    }
    return text;
  }
}

const __ntsc_buffer_constants = {
  MAX_LENGTH: 9007199254740991,
  MAX_STRING_LENGTH: 536870888,
};

export {
  __ntsc_buffer_Buffer as Buffer,
  __ntsc_buffer_atob as atob,
  __ntsc_buffer_btoa as btoa,
  __ntsc_buffer_constants as constants,
  __ntsc_buffer_StringDecoder as StringDecoder,
  // Raw names for the other runtimes (native:net, native:http).
  __ntsc_buffer_Buffer,
  __ntsc_buffer_StringDecoder,
};
