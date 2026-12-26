/** What proves that a server understood the opening handshake: base64(SHA-1(key + a fixed text)). */
import "native:string";
import { __ntsc_array_push_native, __ntsc_string_byte_at_native, __ntsc_string_byte_length_native, __ntsc_string_from_code_unit_native } from "native:ts";

const __NTSC_WEB_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function __ntsc_web_base64(bytes: string): string {
  const length = __ntsc_string_byte_length_native(bytes);
  let out = "";
  let at = 0;
  while (at < length) {
    const a = __ntsc_string_byte_at_native(bytes, at);
    const b = at + 1 < length ? __ntsc_string_byte_at_native(bytes, at + 1) : 0;
    const c = at + 2 < length ? __ntsc_string_byte_at_native(bytes, at + 2) : 0;
    out = out + __NTSC_WEB_BASE64.charAt(a >> 2) + __NTSC_WEB_BASE64.charAt(((a & 3) << 4) | (b >> 4)) +
      (at + 1 < length ? __NTSC_WEB_BASE64.charAt(((b & 15) << 2) | (c >> 6)) : "=") +
      (at + 2 < length ? __NTSC_WEB_BASE64.charAt(c & 63) : "=");
    at += 3;
  }
  return out;
}

function __ntsc_web_turn(value: number, bits: number): number {
  return (value << bits) | (value >>> (32 - bits));
}

/** SHA-1 (RFC 3174) of a short byte string. It is only a check here, not a protection. */
function __ntsc_web_sha1(bytes: string): string {
  const length = __ntsc_string_byte_length_native(bytes);
  let h0 = 0x67452301 | 0;
  let h1 = 0xefcdab89 | 0;
  let h2 = 0x98badcfe | 0;
  let h3 = 0x10325476 | 0;
  let h4 = 0xc3d2e1f0 | 0;
  const blocks = Math.floor((length + 8) / 64) + 1;
  let block = 0;
  while (block < blocks) {
    const words: number[] = [];
    let index = 0;
    while (index < 80) {
      let word = 0;
      if (index < 16) {
        let byte = 0;
        while (byte < 4) {
          const at = block * 64 + index * 4 + byte;
          word = (word << 8) | (at < length ? __ntsc_string_byte_at_native(bytes, at) : at === length ? 128 : 0);
          byte += 1;
        }
        if (block === blocks - 1 && index === 15) word = length * 8;
      } else {
        word = __ntsc_web_turn(words[index - 3]! ^ words[index - 8]! ^ words[index - 14]! ^ words[index - 16]!, 1);
      }
      __ntsc_array_push_native(words, word);
      index += 1;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    index = 0;
    while (index < 80) {
      const mixed = index < 20 ? ((b & c) | (~b & d)) + 0x5a827999
        : index < 40 ? (b ^ c ^ d) + 0x6ed9eba1
        : index < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc
        : (b ^ c ^ d) + 0xca62c1d6;
      const next = (__ntsc_web_turn(a, 5) + mixed + e + words[index]!) | 0;
      e = d;
      d = c;
      c = __ntsc_web_turn(b, 30);
      b = a;
      a = next;
      index += 1;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    block += 1;
  }
  return __ntsc_web_word(h0) + __ntsc_web_word(h1) + __ntsc_web_word(h2) + __ntsc_web_word(h3) + __ntsc_web_word(h4);
}

function __ntsc_web_word(word: number): string {
  return __ntsc_string_from_code_unit_native((word >>> 24) & 255) + __ntsc_string_from_code_unit_native((word >>> 16) & 255) +
    __ntsc_string_from_code_unit_native((word >>> 8) & 255) + __ntsc_string_from_code_unit_native(word & 255);
}

export function __ntsc_web_accept(key: string): string {
  return __ntsc_web_base64(__ntsc_web_sha1(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
}
