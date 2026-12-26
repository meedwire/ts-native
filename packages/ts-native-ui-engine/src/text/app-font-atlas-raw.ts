// The atlas of a face of the app, from the text of the binary to memory, on machine words: 120 KB of base64 go to the sheet in
// well under a millisecond, inside the frame where the face is first drawn.
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

// Triples in base64: how many zeros, how many 255, how many bytes as they are, and those bytes. `to` is already all zeros.
export function unpackAtlasRaw(text: ptr, length: i32, to: ptr): i32 {
  let word = 0, bits = 0, state = 0, at = 0, left = 0;
  for (let i = 0; i < length; i++) {
    const c = mem.readU8(text, i);
    let digit = 0;
    if (c >= 97) digit = c - 71;
    else if (c >= 65) digit = c - 65;
    else if (c >= 48 && c <= 57) digit = c + 4;
    else if (c === 43) digit = 62;
    else if (c === 47) digit = 63;
    else continue;
    word = ((word << 6) | digit) & 16383;
    bits += 6;
    if (bits < 8) continue;
    bits -= 8;
    const byte = (word >>> bits) & 255;
    if (state === 3) {
      mem.writeU8(to, at, byte);
      at += 1;
      left -= 1;
      if (left === 0) state = 0;
    } else if (state === 0) {
      at += byte;
      state = 1;
    } else if (state === 1) {
      const end = at + byte;
      while (at < end) { mem.writeU8(to, at, 255); at += 1; }
      state = 2;
    } else {
      left = byte;
      state = left === 0 ? 0 : 3;
    }
  }
  return at;
}
abi.c(unpackAtlasRaw);
