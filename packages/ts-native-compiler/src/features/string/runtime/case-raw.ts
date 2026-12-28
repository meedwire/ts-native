/** `toLowerCase` and `toUpperCase` on machine words. The tables are read where they are, in the read-only part of the program. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { packedNext, packedOpen } from "./packed.ts";
import { unicodePoint, unicodeSize, unicodeWrite } from "./points.ts";

"use raw";

/** Bytes of a record of `__NTSC_CASE_UPPER` and `__NTSC_CASE_LOWER`, and of `__NTSC_CASE_MORE`. */
const CASE_RUN = 9;
const CASE_MORE = 6;
const CASE_SIGMA = 0x3a3;
const CASE_FINAL_SIGMA = 0x3c2;

/** The three digits at `at`. */
function caseNumber(at: number): number {
  return ((mem.readU8(at, 0) - 48) << 12) | ((mem.readU8(at, 1) - 48) << 6) | (mem.readU8(at, 2) - 48);
}

/** The last run of the table that does not start after `code`, or 0. */
function caseRun(table: number, runs: number, code: number): number {
  let low = 0, high = runs;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (caseNumber(table + middle * CASE_RUN) <= code) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? 0 : table + (low - 1) * CASE_RUN;
}

/** What `code` is next to a capital sigma: nothing (0), ignored (1) or a letter (2). */
function caseKind(code: number, sigma: number): number {
  if (code >= 0x391 && code <= 0x3c9 && code !== 0x3a2) return 2;
  packedOpen(sigma);
  let kind = 0, left = code, size = packedNext();
  while (left >= size) {
    left = left - size;
    kind = kind === 2 ? 0 : kind + 1;
    size = packedNext();
  }
  return kind;
}

/** Whether the capital sigma at `at` ends a word: there is a letter before it and none after it, past what is ignored. */
function caseEndsWord(start: number, at: number, end: number, sigma: number): boolean {
  let near = at, kind = 1;
  while (kind === 1) {
    if (near === start) return false;
    near = near - 1;
    while (near > start && (mem.readU8(near, 0) & 0xc0) === 0x80) near = near - 1;
    kind = caseKind(unicodePoint(near), sigma);
  }
  if (kind === 0) return false;
  near = at + 2;
  while (near < end) {
    const code = unicodePoint(near);
    kind = caseKind(code, sigma);
    if (kind !== 1) return kind === 0;
    near = near + unicodeSize(code);
  }
  return true;
}

/** How many of the first `bytes` bytes are neither past ASCII nor one of the 26 letters from `first` on: with all of them, the text does not change. */
function ntsc_case_same(address: ptr, bytes: i32, first: i32): i32 {
  let at = 0;
  while (at < bytes) {
    const code = mem.readU8(address, at);
    if (code >= 0x80 || (code >= first && code < first + 26)) return at;
    at = at + 1;
  }
  return at;
}
abi.c(ntsc_case_same);

/** Writes ASCII text with its letters from `first` on in the other case. */
function ntsc_case_ascii(address: ptr, bytes: i32, first: i32, out: ptr): void {
  let at = 0;
  while (at < bytes) {
    const code = mem.readU8(address, at);
    mem.writeU8(out, at, code >= first && code < first + 26 ? code ^ 32 : code);
    at = at + 1;
  }
}
abi.c(ntsc_case_ascii);

/**
 * Writes at `out` the text in the other case, as far as `limit` bytes go, and gives how many bytes it takes. `sigma` is 0 for the upper case. What is not
 * UTF-8 stays as it is.
 */
function ntsc_case_map(start: ptr, bytes: i32, out: ptr, limit: i32, table: ptr, runs: i32, more: ptr, sigma: ptr): i32 {
  const end = start + bytes, stop = out + limit, letter = sigma === 0 ? 97 : 65;
  // The run of the last letter, and where the next one starts: the letters of a text are near each other.
  let from = 1, next = 0, span = 0, distance = 0, rest = 0;
  let at = start, to = out;
  while (at < end) {
    const lead = mem.readU8(at, 0);
    if (lead < 0x80) {
      if (to < stop) mem.writeU8(to, 0, lead >= letter && lead < letter + 26 ? lead ^ 32 : lead);
      at = at + 1;
      to = to + 1;
      continue;
    }
    const size = lead < 0xc2 || lead > 0xf4 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
    const code = size === 1 || at + size > end || (mem.readU8(at, 1) & 0xc0) !== 0x80 ? 0 : unicodePoint(at);
    let target = code;
    if (code === CASE_SIGMA && sigma !== 0) target = caseEndsWord(start, at, end, sigma) ? CASE_FINAL_SIGMA : CASE_FINAL_SIGMA + 1;
    else if (code !== 0) {
      if (code < from || code >= next) {
        const run = caseRun(table, runs, code), after = run === 0 ? table : run + CASE_RUN;
        from = run === 0 ? 0 : caseNumber(run);
        next = after === table + runs * CASE_RUN ? 0x110000 : caseNumber(after);
        span = run === 0 ? 0 : ((mem.readU8(run, 3) - 48) << 6) | (mem.readU8(run, 4) - 48);
        distance = run === 0 ? 0x10000 : caseNumber(run + 5);
        rest = run === 0 ? 0 : mem.readU8(run, 8) - 48;
      }
      const place = code - from;
      if (place <= span >> 1 && (place & span & 1) === 0) target = code + distance - 0x10000;
    }
    if (target === code) {
      let left = code === 0 ? 1 : size;
      while (left > 0 && at < end) {
        if (to < stop) mem.writeU8(to, 0, mem.readU8(at, 0));
        at = at + 1;
        to = to + 1;
        left = left - 1;
      }
      continue;
    }
    at = at + size;
    const width = unicodeSize(target);
    if (to + width <= stop) unicodeWrite(to, target);
    to = to + width;
    if (rest !== 0 && code !== CASE_SIGMA) {
      let extra = more + (rest - 1) * CASE_MORE;
      const last = extra + CASE_MORE;
      while (extra < last && caseNumber(extra) !== 0) {
        const piece = caseNumber(extra), room = unicodeSize(piece);
        if (to + room <= stop) unicodeWrite(to, piece);
        to = to + room;
        extra = extra + 3;
      }
    }
  }
  return to - out;
}
abi.c(ntsc_case_map);
