/**
 * DEFLATE (RFC 1951) in its two wrappings, gzip (RFC 1952) and zlib (RFC 1950),
 * for the client of its own (own-http.ts): it takes the body in the pieces the
 * network brings and posts what each one gives straight to the box.
 *
 * As in browsers, curl and Node: "deflate" without the zlib wrapping is taken,
 * what follows the last gzip member is ignored, and a stream that ends early
 * gives what it had; a wrong check sum or an impossible code is an error.
 */
import { abi, foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { webBoxPost, WEB_BOX_PAUSED, WEB_RAW_DATA } from "./mailbox.ts";

"use raw";

const webInflateC = foreign.lib("c");
const webInflateAlloc = webInflateC.fn<(count: usize, size: usize) => ptr>("calloc");
const webInflateDrop = webInflateC.fn<(address: ptr) => void>("free");

// The words of the state.
const INFLATE_HOLD = 0;
const INFLATE_BITS = 8;
const INFLATE_MODE = 16;
const INFLATE_LAST = 24;
/** Bytes of a stored block or of a match still to copy, or lengths still to read. */
const INFLATE_LEFT = 32;
const INFLATE_DISTANCE = 40;
/** Where the window is written, and up to where it was posted. */
const INFLATE_AT = 48;
const INFLATE_SENT = 56;
/** CRC-32 or the two sums of Adler-32, and the length, of the member. */
const INFLATE_SUM = 64;
const INFLATE_TOTAL = 72;
const INFLATE_GZIP = 80;
/** The step inside a header, a trailer or the tables of a block. */
const INFLATE_STEP = 88;
const INFLATE_FLAGS = 96;
/** Of INFLATE_FLAGS, besides those of a gzip header: a whole member came before; there is no wrapping. */
const INFLATE_NEXT = 256;
const INFLATE_BARE = 512;
const INFLATE_LITERALS = 104;
const INFLATE_DISTANCES = 112;
const INFLATE_VALUE = 120;
const INFLATE_SYMBOL = 128;

// A table: how many codes of each length, the symbols in order of code, and the symbol and length of each run of 9 bits.
const TABLE_SYMBOLS = 32;
const TABLE_FAST = 608;
const TABLE_BYTES = 1632;
const INFLATE_CRC = 256;
const INFLATE_LENGTHS = 1280;
const INFLATE_LITERAL_TABLE = 1600;
const INFLATE_DISTANCE_TABLE = 3232;
const INFLATE_SCRATCH = 4864;
const INFLATE_WINDOW = 4928;
const WINDOW_BYTES = 65536;
const WINDOW_KEPT = 32768;

const MODE_GZIP = 0;
const MODE_ZLIB = 1;
const MODE_BLOCK = 2;
const MODE_STORED_LENGTH = 3;
const MODE_STORED = 4;
const MODE_COUNTS = 5;
const MODE_CODE_LENGTHS = 6;
const MODE_LENGTHS = 7;
const MODE_REPEAT = 8;
const MODE_SYMBOL = 9;
const MODE_LENGTH_EXTRA = 10;
const MODE_DISTANCE = 11;
const MODE_DISTANCE_EXTRA = 12;
const MODE_COPY = 13;
const MODE_TRAILER = 14;
const MODE_ENDED = 15;
const MODE_BROKEN = 16;

function ntsc_web_inflate_new(gzip: u32): ptr {
  const state = webInflateAlloc(1, INFLATE_WINDOW + WINDOW_BYTES);
  if (state === 0) return 0;
  mem.writeUsize(state, INFLATE_GZIP, gzip);
  mem.writeUsize(state, INFLATE_MODE, gzip !== 0 ? MODE_GZIP : MODE_ZLIB);
  mem.writeUsize(state, INFLATE_SUM, gzip !== 0 ? 0 : 1);
  let value = 0;
  while (value < 256) {
    let sum = value;
    let bit = 0;
    while (bit < 8) {
      sum = (sum & 1) !== 0 ? (sum >> 1) ^ 0xedb88320 : sum >> 1;
      bit = bit + 1;
    }
    mem.writeU32(state, INFLATE_CRC + value * 4, sum);
    value = value + 1;
  }
  return state;
}
abi.c(ntsc_web_inflate_new);

function ntsc_web_inflate_free(state: ptr): void {
  webInflateDrop(state);
}
abi.c(ntsc_web_inflate_free);

/** Posts what the window has of new. Returns 1 when the box is above its limit. */
function webInflateFlush(state: ptr, box: ptr): u32 {
  const from = mem.readUsize(state, INFLATE_SENT);
  const to = mem.readUsize(state, INFLATE_AT);
  if (from === to) return 0;
  const window = state + INFLATE_WINDOW;
  let index = from;
  if (mem.readUsize(state, INFLATE_GZIP) !== 0) {
    let sum = mem.readUsize(state, INFLATE_SUM) ^ 0xffffffff;
    while (index < to) {
      sum = (sum >> 8) ^ mem.readU32(state, INFLATE_CRC + ((sum ^ mem.readU8(window, index)) & 255) * 4);
      index = index + 1;
    }
    mem.writeUsize(state, INFLATE_SUM, sum ^ 0xffffffff);
  } else {
    let low = mem.readUsize(state, INFLATE_SUM) & 0xffff;
    let high = mem.readUsize(state, INFLATE_SUM) >> 16;
    while (index < to) {
      low = low + mem.readU8(window, index);
      if (low >= 65521) low = low - 65521;
      high = high + low;
      if (high >= 65521) high = high - 65521;
      index = index + 1;
    }
    mem.writeUsize(state, INFLATE_SUM, high * 65536 + low);
  }
  mem.writeUsize(state, INFLATE_TOTAL, mem.readUsize(state, INFLATE_TOTAL) + to - from);
  mem.writeUsize(state, INFLATE_SENT, to);
  return webBoxPost(box, WEB_RAW_DATA, 0, window + from, to - from);
}

/** Makes the table of `count` code lengths. Returns 0 when they are no code: too many, or too few that are not a single one. */
function webInflateTable(state: ptr, table: ptr, lengths: ptr, count: usize): u32 {
  const next = state + INFLATE_SCRATCH;
  mem.fill(table, 0, TABLE_BYTES);
  let index = 0;
  while (index < count) {
    const length = mem.readU8(lengths, index);
    mem.writeU16(table, length * 2, mem.readU16(table, length * 2) + 1);
    index = index + 1;
  }
  const used = count - mem.readU16(table, 0);
  let left = 1;
  let length = 1;
  let first = 0;
  mem.writeU16(next, 2, 0);
  while (length < 16) {
    const here = mem.readU16(table, length * 2);
    left = left * 2;
    if (here > left) return 0;
    left = left - here;
    first = first + here;
    if (length < 15) mem.writeU16(next, length * 2 + 2, first);
    length = length + 1;
  }
  // No code at all is only wrong if one is asked for.
  if (left > 0 && used !== 0 && (used !== 1 || mem.readU16(table, 2) !== 1)) return 0;
  index = 0;
  while (index < count) {
    length = mem.readU8(lengths, index);
    if (length !== 0) {
      const at = mem.readU16(next, length * 2);
      mem.writeU16(table, TABLE_SYMBOLS + at * 2, index);
      mem.writeU16(next, length * 2, at + 1);
    }
    index = index + 1;
  }
  mem.writeU16(table, 0, 0);
  // Every run of 9 bits that starts with a code of up to 9; the bits of a code come first to last.
  let code = 0;
  let symbol = 0;
  length = 1;
  while (length < 10) {
    let here = mem.readU16(table, length * 2);
    while (here > 0) {
      let turned = 0;
      let bit = 0;
      while (bit < length) {
        turned = turned | (((code >> bit) & 1) << (length - 1 - bit));
        bit = bit + 1;
      }
      const entry = mem.readU16(table, TABLE_SYMBOLS + symbol * 2) * 16 + length;
      while (turned < 512) {
        mem.writeU16(table, TABLE_FAST + turned * 2, entry);
        turned = turned + (1 << length);
      }
      code = code + 1;
      symbol = symbol + 1;
      here = here - 1;
    }
    code = code * 2;
    length = length + 1;
  }
  return 1;
}

/** The symbol * 16 + length of the code that `hold` starts with; 0: more bits; 15 * 65536: there is no such code. */
function webInflateCode(table: ptr, hold: usize, bits: usize): usize {
  const fast = mem.readU16(table, TABLE_FAST + (hold & 511) * 2);
  if (fast !== 0) return (fast & 15) <= bits ? fast : 0;
  let code = 0;
  let first = 0;
  let index = 0;
  let length = 1;
  while (length < 16) {
    if (length > bits) return 0;
    code = code | ((hold >> (length - 1)) & 1);
    const count = mem.readU16(table, length * 2);
    if (code < first + count) return mem.readU16(table, TABLE_SYMBOLS + (index + code - first) * 2) * 16 + length;
    index = index + count;
    first = (first + count) * 2;
    code = code * 2;
    length = length + 1;
  }
  return 983040;
}

function webInflateFixed(state: ptr): void {
  const lengths = state + INFLATE_LENGTHS;
  mem.fill(lengths, 8, 144);
  mem.fill(lengths + 144, 9, 112);
  mem.fill(lengths + 256, 7, 24);
  mem.fill(lengths + 280, 8, 8);
  webInflateTable(state, state + INFLATE_LITERAL_TABLE, lengths, 288);
  mem.fill(lengths, 5, 32);
  webInflateTable(state, state + INFLATE_DISTANCE_TABLE, lengths, 32);
}

/** The place of the code length `index` in the list a block has them (RFC 1951, 3.2.7). */
function webInflateOrder(index: usize): usize {
  if (index < 3) return 16 + index;
  if (index === 3) return 0;
  return (index & 1) === 0 ? 6 + index / 2 : 7 - (index - 5) / 2;
}

/**
 * Takes `length` bytes and posts what they give. Returns 0 to go on, 1 to go
 * on once the box has room, 2 when the stream is broken.
 */
function ntsc_web_inflate(state: ptr, box: ptr, input: ptr, length: usize): u32 {
  const window = state + INFLATE_WINDOW;
  const literals = state + INFLATE_LITERAL_TABLE;
  const distances = state + INFLATE_DISTANCE_TABLE;
  const lengths = state + INFLATE_LENGTHS;
  let hold = mem.readUsize(state, INFLATE_HOLD);
  let bits = mem.readUsize(state, INFLATE_BITS);
  let mode = mem.readUsize(state, INFLATE_MODE);
  let left = mem.readUsize(state, INFLATE_LEFT);
  let distance = mem.readUsize(state, INFLATE_DISTANCE);
  let to = mem.readUsize(state, INFLATE_AT);
  let step = mem.readUsize(state, INFLATE_STEP);
  let value = mem.readUsize(state, INFLATE_VALUE);
  let symbol = mem.readUsize(state, INFLATE_SYMBOL);
  let at = 0;
  let full = 0;
  let more = 1;
  while (more !== 0) {
    while (bits < 40 && at < length) {
      hold = hold | (mem.readU8(input, at) << bits);
      bits = bits + 8;
      at = at + 1;
    }
    if (to === WINDOW_BYTES) {
      mem.writeUsize(state, INFLATE_AT, to);
      if (webInflateFlush(state, box) !== 0) full = 1;
      mem.copy(window, window + WINDOW_KEPT, WINDOW_KEPT);
      to = WINDOW_KEPT;
      mem.writeUsize(state, INFLATE_AT, to);
      mem.writeUsize(state, INFLATE_SENT, to);
    }
    if (mode === MODE_SYMBOL) {
      const found = webInflateCode(literals, hold, bits);
      const size = found & 15;
      if (found === 0) more = 0;
      else if (found === 983040) mode = MODE_BROKEN;
      else {
        symbol = found >> 4;
        hold = hold >> size;
        bits = bits - size;
        if (symbol < 256) {
          mem.writeU8(window, to, symbol);
          to = to + 1;
        } else if (symbol === 256) mode = MODE_BLOCK;
        else if (symbol > 285) mode = MODE_BROKEN;
        else mode = MODE_LENGTH_EXTRA;
      }
    } else if (mode === MODE_COPY) {
      let count = WINDOW_BYTES - to;
      if (count > left) count = left;
      left = left - count;
      while (count > 0) {
        mem.writeU8(window, to, mem.readU8(window, to - distance));
        to = to + 1;
        count = count - 1;
      }
      if (left === 0) mode = MODE_SYMBOL;
    } else if (mode === MODE_LENGTH_EXTRA) {
      // 257 to 264: 3 to 10; then four to each number of extra bits; 285: 258.
      const place = symbol - 257;
      const extra = place < 8 || place === 28 ? 0 : (place >> 2) - 1;
      if (bits < extra) more = 0;
      else {
        left = place < 8 ? place + 3 : place === 28 ? 258 : ((4 + (place & 3)) << extra) + 3 + (hold & ((1 << extra) - 1));
        hold = hold >> extra;
        bits = bits - extra;
        mode = MODE_DISTANCE;
      }
    } else if (mode === MODE_DISTANCE) {
      const found = webInflateCode(distances, hold, bits);
      const size = found & 15;
      if (found === 0) more = 0;
      else if (found === 983040 || (found >> 4) > 29) mode = MODE_BROKEN;
      else {
        symbol = found >> 4;
        hold = hold >> size;
        bits = bits - size;
        mode = MODE_DISTANCE_EXTRA;
      }
    } else if (mode === MODE_DISTANCE_EXTRA) {
      const extra = symbol < 4 ? 0 : (symbol >> 1) - 1;
      if (bits < extra) more = 0;
      else {
        distance = symbol < 4 ? symbol + 1 : ((2 + (symbol & 1)) << extra) + 1 + (hold & ((1 << extra) - 1));
        hold = hold >> extra;
        bits = bits - extra;
        mode = distance > to ? MODE_BROKEN : MODE_COPY;
      }
    } else if (mode === MODE_BLOCK) {
      if (mem.readUsize(state, INFLATE_LAST) !== 0) {
        hold = hold >> (bits & 7);
        bits = bits - (bits & 7);
        mode = MODE_TRAILER;
        step = 0;
        value = 0;
      } else if (bits < 3) more = 0;
      else {
        const kind = (hold >> 1) & 3;
        mem.writeUsize(state, INFLATE_LAST, hold & 1);
        hold = hold >> 3;
        bits = bits - 3;
        step = 0;
        if (kind === 0) {
          hold = hold >> (bits & 7);
          bits = bits - (bits & 7);
          mode = MODE_STORED_LENGTH;
        } else if (kind === 1) {
          webInflateFixed(state);
          mode = MODE_SYMBOL;
        } else mode = kind === 2 ? MODE_COUNTS : MODE_BROKEN;
      }
    } else if (mode === MODE_STORED_LENGTH) {
      if (bits < 32) more = 0;
      else {
        left = hold & 0xffff;
        mode = ((hold >> 16) & 0xffff) !== (left ^ 0xffff) ? MODE_BROKEN : MODE_STORED;
        hold = hold >> 32;
        bits = bits - 32;
      }
    } else if (mode === MODE_STORED) {
      if (left === 0) mode = MODE_BLOCK;
      else if (bits < 8) more = 0;
      else {
        mem.writeU8(window, to, hold & 255);
        to = to + 1;
        left = left - 1;
        hold = hold >> 8;
        bits = bits - 8;
      }
    } else if (mode === MODE_COUNTS) {
      if (bits < 14) more = 0;
      else {
        const some = (hold & 31) + 257;
        const others = ((hold >> 5) & 31) + 1;
        left = ((hold >> 10) & 15) + 4;
        hold = hold >> 14;
        bits = bits - 14;
        mem.writeUsize(state, INFLATE_LITERALS, some);
        mem.writeUsize(state, INFLATE_DISTANCES, others);
        mem.fill(lengths, 0, 320);
        step = 0;
        mode = some > 286 || others > 30 ? MODE_BROKEN : MODE_CODE_LENGTHS;
      }
    } else if (mode === MODE_CODE_LENGTHS) {
      if (step === left) {
        mode = webInflateTable(state, distances, lengths, 19) !== 0 ? MODE_LENGTHS : MODE_BROKEN;
        mem.fill(lengths, 0, 320);
        step = 0;
      } else if (bits < 3) more = 0;
      else {
        mem.writeU8(lengths, webInflateOrder(step), hold & 7);
        hold = hold >> 3;
        bits = bits - 3;
        step = step + 1;
      }
    } else if (mode === MODE_LENGTHS) {
      const some = mem.readUsize(state, INFLATE_LITERALS);
      const others = mem.readUsize(state, INFLATE_DISTANCES);
      if (step === some + others) {
        // Without the code of the end a block has no end.
        if (mem.readU8(lengths, 256) === 0) mode = MODE_BROKEN;
        else if (webInflateTable(state, literals, lengths, some) === 0) mode = MODE_BROKEN;
        else mode = webInflateTable(state, distances, lengths + some, others) !== 0 ? MODE_SYMBOL : MODE_BROKEN;
      } else {
        const found = webInflateCode(distances, hold, bits);
        const size = found & 15;
        if (found === 0) more = 0;
        else if (found === 983040) mode = MODE_BROKEN;
        else {
          symbol = found >> 4;
          hold = hold >> size;
          bits = bits - size;
          if (symbol < 16) {
            mem.writeU8(lengths, step, symbol);
            step = step + 1;
          } else mode = MODE_REPEAT;
        }
      }
    } else if (mode === MODE_REPEAT) {
      const extra = symbol === 16 ? 2 : symbol === 17 ? 3 : 7;
      if (bits < extra) more = 0;
      else {
        let count = (hold & ((1 << extra) - 1)) + (symbol === 18 ? 11 : 3);
        hold = hold >> extra;
        bits = bits - extra;
        if (step + count > mem.readUsize(state, INFLATE_LITERALS) + mem.readUsize(state, INFLATE_DISTANCES) || (symbol === 16 && step === 0)) mode = MODE_BROKEN;
        else {
          const again = symbol === 16 ? mem.readU8(lengths, step - 1) : 0;
          while (count > 0) {
            mem.writeU8(lengths, step, again);
            step = step + 1;
            count = count - 1;
          }
          mode = MODE_LENGTHS;
        }
      }
    } else if (mode === MODE_TRAILER) {
      const gzip = mem.readUsize(state, INFLATE_GZIP);
      if (mem.readUsize(state, INFLATE_FLAGS) === INFLATE_BARE) mode = MODE_ENDED;
      else if (step === (gzip !== 0 ? 8 : 4)) {
        mem.writeUsize(state, INFLATE_AT, to);
        if (webInflateFlush(state, box) !== 0) full = 1;
        const sum = mem.readUsize(state, INFLATE_SUM);
        if (gzip === 0) mode = value === sum ? MODE_ENDED : MODE_BROKEN;
        else if ((value & 0xffffffff) !== sum || (value >> 32) !== (mem.readUsize(state, INFLATE_TOTAL) & 0xffffffff)) mode = MODE_BROKEN;
        else {
          // Another member may follow.
          mem.writeUsize(state, INFLATE_SUM, 0);
          mem.writeUsize(state, INFLATE_TOTAL, 0);
          mem.writeUsize(state, INFLATE_LAST, 0);
          mem.writeUsize(state, INFLATE_FLAGS, INFLATE_NEXT);
          mode = MODE_GZIP;
        }
        step = 0;
      } else if (bits < 8) more = 0;
      else {
        value = gzip !== 0 ? value | ((hold & 255) << (step * 8)) : value * 256 + (hold & 255);
        hold = hold >> 8;
        bits = bits - 8;
        step = step + 1;
      }
    } else if (mode === MODE_GZIP) {
      // step 0 to 9: the fixed bytes; 10 and 11: the length of the extra field; 12: the field; 13: the name; 14: the comment; 15 and 16: the check of the header.
      const flags = mem.readUsize(state, INFLATE_FLAGS);
      if (step === 10 && (flags & 4) === 0) step = 13;
      else if (step === 12 && left === 0) step = 13;
      else if (step === 13 && (flags & 8) === 0) step = 14;
      else if (step === 14 && (flags & 16) === 0) step = 15;
      else if (step === 17 || (step === 15 && (flags & 2) === 0)) mode = MODE_BLOCK;
      else if (bits < 8) more = 0;
      else {
        const byte = hold & 255;
        hold = hold >> 8;
        bits = bits - 8;
        if (step < 3 && byte !== (step === 0 ? 31 : step === 1 ? 139 : 8)) {
          // After a whole member it is only something left at the end.
          mode = flags === INFLATE_NEXT ? MODE_ENDED : MODE_BROKEN;
        } else if (step === 3) {
          mem.writeUsize(state, INFLATE_FLAGS, byte);
          if (byte > 31) mode = MODE_BROKEN;
        } else if (step === 10) left = byte;
        else if (step === 11) left = left + byte * 256;
        if (step === 12) left = left - 1;
        else if (step === 13 || step === 14) {
          if (byte === 0) step = step + 1;
        } else step = step + 1;
      }
    } else if (mode === MODE_ZLIB) {
      if (bits < 16) more = 0;
      else if ((hold & 15) !== 8) {
        mem.writeUsize(state, INFLATE_FLAGS, INFLATE_BARE);
        mode = MODE_BLOCK;
      } else {
        const both = (hold & 255) * 256 + ((hold >> 8) & 255);
        // A preset dictionary is of nobody here.
        mode = both % 31 !== 0 || (both & 32) !== 0 ? MODE_BROKEN : MODE_BLOCK;
        hold = hold >> 16;
        bits = bits - 16;
      }
    } else more = 0;
  }
  mem.writeUsize(state, INFLATE_AT, to);
  if (mode < MODE_BROKEN && webInflateFlush(state, box) !== 0) full = 1;
  mem.writeUsize(state, INFLATE_HOLD, hold);
  mem.writeUsize(state, INFLATE_BITS, bits);
  mem.writeUsize(state, INFLATE_MODE, mode);
  mem.writeUsize(state, INFLATE_LEFT, left);
  mem.writeUsize(state, INFLATE_DISTANCE, distance);
  mem.writeUsize(state, INFLATE_STEP, step);
  mem.writeUsize(state, INFLATE_VALUE, value);
  mem.writeUsize(state, INFLATE_SYMBOL, symbol);
  if (mode === MODE_BROKEN) return 2;
  if (full !== 0) mem.writeU32(box, WEB_BOX_PAUSED, 1);
  return full;
}
abi.c(ntsc_web_inflate);
