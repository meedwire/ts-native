/**
 * TextEncoder and TextDecoder: Node's globals (lib/internal/encoding.js), woven
 * only when a program names one of them. Strings are UTF-8 bytes (the ts-native
 * contract), so encode is a copy of the string's bytes; utf-8 decoding replaces
 * each maximal invalid subpart with U+FFFD, as the WHATWG decoder (and Node's
 * Buffer#toString) does.
 *
 * Encodings: utf-8, utf-16le and windows-1252 (the labels latin1, ascii...),
 * the ones Node decodes without ICU; any other label is ERR_ENCODING_NOT_SUPPORTED.
 */
import { mem } from "native:mem";
import {
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_out_native,
} from "native:ts";
import { __ntsc_errors_received } from "native:errors";
import { __ntsc_string_well_formed_utf8 } from "native:string";

interface __NtscEncodingTypedInternals {
  __ntsc_address: number;
}

function __ntsc_encoding_address(view: Uint8Array): number {
  return (view as unknown as __NtscEncodingTypedInternals).__ntsc_address;
}

function __ntsc_encoding_error(error: Error, code: string): Error {
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

/** The bytes of a view as a byte string (any byte value kept). */
function __ntsc_encoding_bytes(view: Uint8Array): string {
  if (view.length === 0) return "";
  return __ntsc_string_from_bytes_native(__ntsc_encoding_address(view), view.length);
}

/** A byte string's bytes as a fresh Uint8Array (not a Buffer, as Node's encode). */
function __ntsc_encoding_to_view(bytes: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (length > 0) mem.copy(__ntsc_encoding_address(out), __ntsc_string_data_address_native(bytes), length);
  return out;
}

/** The UTF-8 sequence length a lead byte announces (0: not a lead byte). */
function __ntsc_encoding_utf8_size(lead: number): number {
  if (lead < 0x80) return 1;
  if (lead >= 0xc2 && lead <= 0xdf) return 2;
  if (lead >= 0xe0 && lead <= 0xef) return 3;
  if (lead >= 0xf0 && lead <= 0xf4) return 4;
  return 0;
}

/** The byte after `lead` may continue its sequence (the WHATWG bounds of E0, ED, F0, F4). */
function __ntsc_encoding_utf8_second_ok(lead: number, byte: number): boolean {
  if (lead === 0xe0) return byte >= 0xa0 && byte <= 0xbf;
  if (lead === 0xed) return byte >= 0x80 && byte <= 0x9f;
  if (lead === 0xf0) return byte >= 0x90 && byte <= 0xbf;
  if (lead === 0xf4) return byte >= 0x80 && byte <= 0x8f;
  return byte >= 0x80 && byte <= 0xbf;
}

/** Where an unfinished but still valid sequence starts at the end of `bytes` (its length when none). */
function __ntsc_encoding_utf8_tail(bytes: string): number {
  const length = bytes.byteLength;
  const address = __ntsc_string_data_address_native(bytes);
  let start = length - 1;
  while (start >= 0 && start >= length - 3) {
    const byte = mem.readU8(address, start);
    if (byte < 0x80 || byte >= 0xc0) break;
    start = start - 1;
  }
  if (start < 0 || start < length - 3) return length;
  const lead = mem.readU8(address, start);
  const size = __ntsc_encoding_utf8_size(lead);
  if (size <= 1 || start + size <= length) return length;
  if (start + 1 < length && !__ntsc_encoding_utf8_second_ok(lead, mem.readU8(address, start + 1))) return length;
  return start;
}

// windows-1252 code points of the bytes 0x80..0x9F (the rest are latin-1).
const __NTSC_ENCODING_1252 = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/** Appends the UTF-8 bytes of a code point at `at` of `out`; returns the new end. */
function __ntsc_encoding_put(out: Uint8Array, at: number, code: number): number {
  const address = __ntsc_encoding_address(out);
  if (code < 0x80) {
    mem.writeU8(address, at, code);
    return at + 1;
  }
  if (code < 0x800) {
    mem.writeU8(address, at, 0xc0 | (code >> 6));
    mem.writeU8(address, at + 1, 0x80 | (code & 0x3f));
    return at + 2;
  }
  if (code < 0x10000) {
    mem.writeU8(address, at, 0xe0 | (code >> 12));
    mem.writeU8(address, at + 1, 0x80 | ((code >> 6) & 0x3f));
    mem.writeU8(address, at + 2, 0x80 | (code & 0x3f));
    return at + 3;
  }
  mem.writeU8(address, at, 0xf0 | (code >> 18));
  mem.writeU8(address, at + 1, 0x80 | ((code >> 12) & 0x3f));
  mem.writeU8(address, at + 2, 0x80 | ((code >> 6) & 0x3f));
  mem.writeU8(address, at + 3, 0x80 | (code & 0x3f));
  return at + 4;
}

/** The WHATWG name of a label, or "" when it is not one this runtime decodes. */
function __ntsc_encoding_from_label(label: string): string {
  const name = label.trim().toLowerCase();
  if (name === "utf-8" || name === "utf8" || name === "unicode-1-1-utf-8" || name === "unicode11utf8" ||
    name === "unicode20utf8" || name === "x-unicode20utf8") return "utf-8";
  if (name === "utf-16le" || name === "utf-16" || name === "ucs-2" || name === "unicode" || name === "csunicode" ||
    name === "iso-10646-ucs-2" || name === "unicodefeff") return "utf-16le";
  if (name === "windows-1252" || name === "latin1" || name === "ascii" || name === "us-ascii" || name === "iso-8859-1" ||
    name === "iso8859-1" || name === "iso88591" || name === "iso_8859-1" || name === "iso_8859-1:1987" || name === "l1" ||
    name === "cp1252" || name === "cp819" || name === "csisolatin1" || name === "ibm819" || name === "iso-ir-100" ||
    name === "ansi_x3.4-1968" || name === "x-cp1252") return "windows-1252";
  return "";
}

export class __ntsc_util_TextEncoder {
  get encoding(): string {
    return "utf-8";
  }

  encode(input?: unknown): Uint8Array {
    const text: string = input === undefined ? "" : __ntsc_string_out_native("" + input);
    return __ntsc_encoding_to_view(text, text.byteLength);
  }

  /** Whole characters only; `read` counts UTF-16 code units, as in JavaScript. */
  encodeInto(src: unknown, dest: unknown): { read: number; written: number } {
    if (typeof src !== "string") {
      throw __ntsc_encoding_error(new TypeError("The \"src\" argument must be of type string. Received " + __ntsc_errors_received(src)), "ERR_INVALID_ARG_TYPE");
    }
    if (!(dest instanceof Uint8Array)) {
      throw __ntsc_encoding_error(new TypeError("The \"dest\" argument must be an instance of Uint8Array. Received " + __ntsc_errors_received(dest)), "ERR_INVALID_ARG_TYPE");
    }
    const address = __ntsc_string_data_address_native(__ntsc_string_out_native(src));
    let read = 0;
    let written = 0;
    while (written < src.byteLength) {
      const size = __ntsc_encoding_utf8_size(mem.readU8(address, written));
      const step = size === 0 ? 1 : size;
      if (written + step > dest.length) break;
      written = written + step;
      read = read + (step === 4 ? 2 : 1);
    }
    if (written > 0) mem.copy(__ntsc_encoding_address(dest), address, written);
    return { read, written };
  }
}

export class __ntsc_util_TextDecoder {
  __ntsc_encoding: string;
  __ntsc_fatal: boolean;
  __ntsc_ignore_bom: boolean;
  /** Bytes of an unfinished character kept by a decode with { stream: true }. */
  __ntsc_pending: string;
  __ntsc_bom_seen: boolean;

  constructor(encoding?: unknown, options?: unknown) {
    const label = encoding === undefined ? "utf-8" : "" + encoding;
    if (options !== undefined && options !== null && typeof options !== "object") {
      throw __ntsc_encoding_error(new TypeError("The \"options\" argument must be of type object. Received " + __ntsc_errors_received(options)), "ERR_INVALID_ARG_TYPE");
    }
    const name = __ntsc_encoding_from_label(label);
    if (name === "") {
      throw __ntsc_encoding_error(new RangeError("The \"" + label + "\" encoding is not supported"), "ERR_ENCODING_NOT_SUPPORTED");
    }
    const flags = options === undefined || options === null ? null : options as { fatal?: unknown; ignoreBOM?: unknown };
    this.__ntsc_encoding = name;
    this.__ntsc_fatal = flags !== null && !!flags.fatal;
    this.__ntsc_ignore_bom = flags !== null && !!flags.ignoreBOM;
    this.__ntsc_pending = "";
    this.__ntsc_bom_seen = false;
  }

  get encoding(): string {
    return this.__ntsc_encoding;
  }

  get fatal(): boolean {
    return this.__ntsc_fatal;
  }

  get ignoreBOM(): boolean {
    return this.__ntsc_ignore_bom;
  }

  decode(input?: unknown, options?: unknown): string {
    let bytes = "";
    if (input !== undefined) {
      let view: Uint8Array;
      if (input instanceof ArrayBuffer) {
        view = new Uint8Array(input);
      } else if (ArrayBuffer.isView(input)) {
        const typed = input as Uint8Array;
        view = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      } else {
        throw __ntsc_encoding_error(new TypeError("The \"input\" argument must be an instance of SharedArrayBuffer, ArrayBuffer or ArrayBufferView."), "ERR_INVALID_ARG_TYPE");
      }
      bytes = __ntsc_encoding_bytes(view);
    }
    const stream = options !== undefined && options !== null && !!(options as { stream?: unknown }).stream;
    const all = this.__ntsc_pending + bytes;
    let out: string;
    if (this.__ntsc_encoding === "utf-8") out = this.__ntsc_decode_utf8(all, stream);
    else if (this.__ntsc_encoding === "utf-16le") out = this.__ntsc_decode_utf16le(all, stream);
    else out = this.__ntsc_decode_1252(all);
    if (!this.__ntsc_ignore_bom && !this.__ntsc_bom_seen && out.byteLength > 0) {
      const address = __ntsc_string_data_address_native(out);
      if (out.byteLength >= 3 && mem.readU8(address, 0) === 0xef && mem.readU8(address, 1) === 0xbb && mem.readU8(address, 2) === 0xbf) {
        out = out.byteSlice(3);
      }
      this.__ntsc_bom_seen = true;
    }
    // A decode without { stream: true } ends the stream: the next one starts over (its BOM too).
    if (!stream) {
      this.__ntsc_pending = "";
      this.__ntsc_bom_seen = false;
    }
    return out;
  }

  __ntsc_invalid(): Error {
    return __ntsc_encoding_error(new TypeError("The encoded data was not valid for encoding " + this.__ntsc_encoding), "ERR_ENCODING_INVALID_ENCODED_DATA");
  }

  __ntsc_decode_utf8(all: string, stream: boolean): string {
    const cut = stream ? __ntsc_encoding_utf8_tail(all) : all.byteLength;
    const body = cut === all.byteLength ? all : all.byteSlice(0, cut);
    this.__ntsc_pending = cut === all.byteLength ? "" : all.byteSlice(cut);
    const decoded = __ntsc_string_well_formed_utf8(body);
    if (this.__ntsc_fatal && decoded !== body) {
      this.__ntsc_pending = "";
      throw this.__ntsc_invalid();
    }
    return decoded;
  }

  __ntsc_decode_utf16le(all: string, stream: boolean): string {
    const address = __ntsc_string_data_address_native(all);
    const out = new Uint8Array(all.byteLength * 2 + 4);
    let at = 0;
    let index = 0;
    this.__ntsc_pending = "";
    while (index + 1 < all.byteLength) {
      const unit = mem.readU8(address, index) | (mem.readU8(address, index + 1) << 8);
      if (unit >= 0xd800 && unit <= 0xdbff) {
        if (index + 3 >= all.byteLength) {
          if (stream) break;
          if (this.__ntsc_fatal) throw this.__ntsc_invalid();
          at = __ntsc_encoding_put(out, at, 0xfffd);
          index = index + 2;
          continue;
        }
        const next = mem.readU8(address, index + 2) | (mem.readU8(address, index + 3) << 8);
        if (next >= 0xdc00 && next <= 0xdfff) {
          at = __ntsc_encoding_put(out, at, 0x10000 + ((unit - 0xd800) << 10) + (next - 0xdc00));
          index = index + 4;
          continue;
        }
        if (this.__ntsc_fatal) throw this.__ntsc_invalid();
        at = __ntsc_encoding_put(out, at, 0xfffd);
        index = index + 2;
        continue;
      }
      if (unit >= 0xdc00 && unit <= 0xdfff) {
        if (this.__ntsc_fatal) throw this.__ntsc_invalid();
        at = __ntsc_encoding_put(out, at, 0xfffd);
      } else {
        at = __ntsc_encoding_put(out, at, unit);
      }
      index = index + 2;
    }
    if (index < all.byteLength) {
      if (stream) {
        this.__ntsc_pending = all.byteSlice(index);
      } else {
        if (this.__ntsc_fatal) throw this.__ntsc_invalid();
        at = __ntsc_encoding_put(out, at, 0xfffd);
      }
    }
    return __ntsc_string_from_bytes_native(__ntsc_encoding_address(out), at);
  }

  __ntsc_decode_1252(all: string): string {
    const address = __ntsc_string_data_address_native(all);
    const out = new Uint8Array(all.byteLength * 3);
    let at = 0;
    let index = 0;
    while (index < all.byteLength) {
      const byte = mem.readU8(address, index);
      at = __ntsc_encoding_put(out, at, byte >= 0x80 && byte <= 0x9f ? __NTSC_ENCODING_1252[byte - 0x80]! : byte);
      index = index + 1;
    }
    this.__ntsc_pending = "";
    return __ntsc_string_from_bytes_native(__ntsc_encoding_address(out), at);
  }
}

export { __ntsc_util_TextEncoder as TextEncoder, __ntsc_util_TextDecoder as TextDecoder };
