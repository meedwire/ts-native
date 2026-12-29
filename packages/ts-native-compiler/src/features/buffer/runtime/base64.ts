/**
 * `atob` and `btoa` of native:buffer, woven only when a source imports one of them. As in the web, a character of the text is a byte;
 * what is not base64, or a character above 0xff, throws the DOMException of the web instead of being skipped as `Buffer.from` does.
 */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_events_DOMException } from "../../events/runtime/dom-exception.ts";
import { __ntsc_buffer_bytes_address } from "./address.ts";

const __NTSC_BUFFER_TEXT_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function __ntsc_buffer_invalid_character(): __ntsc_events_DOMException {
  return new __ntsc_events_DOMException("Invalid character", "InvalidCharacterError");
}

/** The six bits of a character, -1 for a space of ASCII, -2 for what does not belong. */
function __ntsc_buffer_six_bits(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 71;
  if (code >= 48 && code <= 57) return code + 4;
  if (code === 43) return 62;
  if (code === 47) return 63;
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13 ? -1 : -2;
}

export function __ntsc_buffer_atob(text: string): string {
  const size = text.byteLength;
  // Each byte becomes one character: one or two bytes of UTF-8.
  const out = new Uint8Array(Math.floor(size / 4) * 6 + 6), to = __ntsc_buffer_bytes_address(out);
  let bits = 0, digits = 0, pads = 0, length = 0;
  for (let at = 0; at < size; at++) {
    const code = text.byteAt(at), value = code === 61 ? -3 : __ntsc_buffer_six_bits(code);
    if (value === -1) continue;
    if (value === -3 && pads < 2) {
      pads += 1;
      continue;
    }
    if (value < 0 || pads > 0) throw __ntsc_buffer_invalid_character();
    bits = ((bits << 6) | value) & 0xffff;
    digits += 1;
    if (digits % 4 === 1) continue;
    const byte = (bits >> (6 - 2 * ((digits - 1) % 4))) & 255;
    if (byte < 128) {
      mem.writeU8(to, length, byte);
      length += 1;
    } else {
      mem.writeU8(to, length, 0xc0 | (byte >> 6));
      mem.writeU8(to, length + 1, 0x80 | (byte & 63));
      length += 2;
    }
  }
  if (digits % 4 === 1) throw new __ntsc_events_DOMException("The string to be decoded is not correctly encoded.", "InvalidCharacterError");
  if (pads > 0 && (digits + pads) % 4 !== 0) throw __ntsc_buffer_invalid_character();
  return length === 0 ? "" : __ntsc_string_from_bytes_native(to, length);
}

export function __ntsc_buffer_btoa(text: string): string {
  const size = text.byteLength;
  const out = new Uint8Array(Math.ceil(size / 3) * 4), to = __ntsc_buffer_bytes_address(out), alphabet = __ntsc_string_data_address_native(__NTSC_BUFFER_TEXT_BASE64);
  let bits = 0, waiting = 0, length = 0;
  for (let at = 0; at < size; at++) {
    let byte = text.byteAt(at);
    if (byte >= 128) {
      // U+0080 to U+00FF are C2 or C3 and one byte more.
      if (byte > 0xc3) throw __ntsc_buffer_invalid_character();
      at += 1;
      byte = ((byte & 3) << 6) | (text.byteAt(at) & 63);
    }
    bits = (bits << 8) | byte;
    waiting += 1;
    if (waiting < 3) continue;
    mem.writeU8(to, length, mem.readU8(alphabet, (bits >> 18) & 63));
    mem.writeU8(to, length + 1, mem.readU8(alphabet, (bits >> 12) & 63));
    mem.writeU8(to, length + 2, mem.readU8(alphabet, (bits >> 6) & 63));
    mem.writeU8(to, length + 3, mem.readU8(alphabet, bits & 63));
    length += 4;
    bits = waiting = 0;
  }
  if (waiting > 0) {
    const last = waiting === 1 ? bits << 16 : bits << 8;
    mem.writeU8(to, length, mem.readU8(alphabet, (last >> 18) & 63));
    mem.writeU8(to, length + 1, mem.readU8(alphabet, (last >> 12) & 63));
    mem.writeU8(to, length + 2, waiting === 1 ? 61 : mem.readU8(alphabet, (last >> 6) & 63));
    mem.writeU8(to, length + 3, 61);
    length += 4;
  }
  return length === 0 ? "" : __ntsc_string_from_bytes_native(to, length);
}

export { __ntsc_buffer_atob as atob, __ntsc_buffer_btoa as btoa };
