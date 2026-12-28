/** The order of texts on the numbers of `canonical-raw.ts` (see `collate.ts`): the big table, the weights of a text and the comparison of two. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { packedNear, packedNext, packedOpen } from "./packed.ts";

"use raw";

/** What `sensitivity` compares after the letters: nothing, accents, case, or accents and then every other difference. `numeric` adds 4. */
const COLLATE_ACCENT = 1;
const COLLATE_CASE = 2;
const COLLATE_VARIANT = 3;
const COLLATE_NUMERIC = 4;
/** The answers besides 0: the first text comes before or after, or it is not known yet, because the text needs the big table, or two Han characters their order. */
const COLLATE_BEFORE = 1;
const COLLATE_AFTER = 2;
const COLLATE_UNKNOWN = 3;
/** Not a digit. */
const COLLATE_NONE = 10;

/** The head of the big table: addresses from its start, and then ranks. The first one is a word, the address of the order of the Han characters. */
const COLLATE_HAN = 0;
const COLLATE_RUNS = 8;
const COLLATE_SIZE = 12;
const COLLATE_STYLES = 16;
const COLLATE_LISTS = 20;
const COLLATE_STEPS = 24;
const COLLATE_STEPS_SIZE = 28;
const COLLATE_DIGITS = 32;
const COLLATE_DIGITS_SIZE = 36;
const COLLATE_ZERO = 40;
const COLLATE_HAN_RANK = 44;
const COLLATE_HAN_SIZE = 48;
const COLLATE_IS_NUMERIC = 52;
/** A bit for each page of 64 code points that has the first one of a contraction, and the run where each page of 128 starts. */
const COLLATE_STARTERS = 56;
const COLLATE_PAGES = 312;
const COLLATE_HEAD = 2364;

/** What a run is, above its rank (18 bits) and its style (9): a rank that grows, a rank for all, a list, or the place of the code point. */
const COLLATE_FLAT = 1;
const COLLATE_LIST = 2;
const COLLATE_LOOSE = 3;
/** The style of a letter without accent, in lower case. */
const COLLATE_PLAIN = 1;
/** An item that a contraction took from further on. */
const COLLATE_TAKEN = 0xffffffff;
/** The most weights that one step writes: a number of 254 digits. */
const COLLATE_MOST = 300;

/** Reads `count` weights at `to` and gives the last rank; how many they are goes before them. */
function collateReadList(to: number, count: number, near: number): number {
  let at = 0, rank = near;
  mem.writeU32(to, 0, count);
  while (at < count) {
    at = at + 1;
    const style = packedNext();
    rank = packedNear(rank);
    mem.writeU32(to, at * 4, rank * 512 + style);
  }
  return rank;
}

function collateReadStyles(to: number, size: number): void {
  let at = 0, second = 0;
  while (at < size) {
    second = packedNear(second);
    const rest = packedNext();
    mem.writeU32(to, at * 4, second * 65536 + (rest >> 5) * 256 + (rest & 31));
    at = at + 1;
  }
}

/** Reads the runs and marks where each page starts. Gives how many numbers of the lists were used. */
function collateReadRuns(table: number, runs: number, size: number, lists: number): number {
  let run = 0, code = 0, near = 0, used = 0, page = 0;
  while (run < size) {
    const head = packedNext();
    let count = 1, info = 0;
    if (head === 0) {
      count = packedNext();
      info = COLLATE_LOOSE << 27;
    } else if (head === 1) {
      const many = packedNext();
      info = (COLLATE_LIST << 27) + used;
      near = collateReadList(lists + used * 4, many, near);
      used = used + many + 1;
    } else {
      const shape = (head - 2) % 9, style = (head - 2 - shape) / 9, jump = shape % 3;
      if (shape > 2) count = packedNext();
      near = jump === 2 ? packedNear(near) : near + jump;
      info = (shape > 5 ? COLLATE_FLAT << 27 : 0) + style * 0x40000 + near;
      if (shape <= 5) near = near + count - 1;
    }
    while (page <= 1024 && page * 128 < code + count) {
      mem.writeU16(table, COLLATE_PAGES + page * 2, run);
      page = page + 1;
    }
    mem.writeU32(runs, run * 8, code);
    mem.writeU32(runs, run * 8 + 4, info);
    code = code + count;
    run = run + 1;
  }
  return used;
}

function collateReadSteps(table: number, steps: number, size: number, lists: number, first: number): void {
  let at = 0, state = 0, code = 0, near = 0, used = first;
  while (at < size) {
    const more = packedNext();
    if (more > 0) code = 0;
    state = state + more;
    code = code + packedNext();
    const count = packedNext(), next = packedNext(), kind = packedNext();
    if (state === 0) {
      const page = code >> 6, byte = COLLATE_STARTERS + (page >> 3);
      mem.writeU8(table, byte, mem.readU8(table, byte) | (1 << (page & 7)));
    }
    mem.writeU32(steps, at * 12, state * 0x200000 + code);
    mem.writeU16(steps, at * 12 + 4, count);
    mem.writeU16(steps, at * 12 + 6, next);
    mem.writeU32(steps, at * 12 + 8, kind < 2 ? kind : used + 2);
    if (kind > 1) {
      near = collateReadList(lists + used * 4, kind - 1, near);
      used = used + kind;
    }
    at = at + 1;
  }
}

function collateReadDigits(to: number, size: number): void {
  let at = 0, code = 0;
  while (at < size) {
    code = code + packedNext();
    mem.writeU32(to, at * 4, code);
    at = at + 1;
  }
}

/** Writes the place of each Han character in the order, by its place among their code points. */
function collateReadHan(room: number, starts: number, runs: number): void {
  let left = runs, place = 1;
  while (left > 0) {
    const head = packedNext(), shape = head % 6, block = (head - shape) / 6;
    let count = shape < 3 ? shape + 1 : shape === 4 ? 1 : packedNext();
    let at = mem.readU32(starts, block * 4);
    if (shape > 3) at = packedNear(at);
    while (count > 0) {
      mem.writeU32(room, at * 4, place);
      place = place + 1;
      at = at + 1;
      count = count - 1;
    }
    mem.writeU32(starts, block * 4, at);
    left = left - 1;
  }
}

/** How many bytes the table of `packed` takes. */
function ntsc_collate_table_bytes(packed: ptr): i32 {
  packedOpen(packed);
  const size = packedNext(), listed = packedNext(), styled = packedNext(), stepped = packedNext();
  packedNext();
  packedNext();
  packedNext();
  return COLLATE_HEAD + size * 8 + styled * 4 + listed * 4 + stepped * 12 + packedNext() * 4;
}
abi.c(ntsc_collate_table_bytes);

/** Lays out at `table` the table of `packed`. */
function ntsc_collate_lay_out(packed: ptr, table: ptr): void {
  packedOpen(packed);
  const size = packedNext(), listed = packedNext(), styled = packedNext(), stepped = packedNext();
  const zero = packedNext(), hanRank = packedNext(), hanSize = packedNext(), digits = packedNext();
  const runs = COLLATE_HEAD, styles = runs + size * 8, lists = styles + styled * 4, steps = lists + listed * 4, decimals = steps + stepped * 12;
  mem.fill(table, 0, COLLATE_HEAD);
  mem.writeU32(table, COLLATE_RUNS, runs);
  mem.writeU32(table, COLLATE_SIZE, size);
  mem.writeU32(table, COLLATE_STYLES, styles);
  mem.writeU32(table, COLLATE_LISTS, lists);
  mem.writeU32(table, COLLATE_STEPS, steps);
  mem.writeU32(table, COLLATE_STEPS_SIZE, stepped);
  mem.writeU32(table, COLLATE_DIGITS, decimals);
  mem.writeU32(table, COLLATE_DIGITS_SIZE, digits);
  mem.writeU32(table, COLLATE_ZERO, zero);
  mem.writeU32(table, COLLATE_HAN_RANK, hanRank);
  mem.writeU32(table, COLLATE_HAN_SIZE, hanSize);
  collateReadStyles(table + styles, styled);
  const used = collateReadRuns(table, table + runs, size, table + lists);
  collateReadSteps(table, table + steps, stepped, table + lists, used);
  collateReadDigits(table + decimals, digits);
}
abi.c(ntsc_collate_lay_out);

/** Writes at `room` the order of the Han characters, with 64 bytes at `starts` to work in, and tells the table where it is. */
function ntsc_collate_lay_han(packed: ptr, room: ptr, starts: ptr, table: ptr): void {
  packedOpen(packed);
  const runs = packedNext(), blocks = packedNext();
  collateReadDigits(starts, blocks);
  collateReadHan(room, starts, runs);
  mem.writeUsize(table, COLLATE_HAN, room);
}
abi.c(ntsc_collate_lay_han);

/** The address of the last run that starts at `code` or before. */
function collateRun(table: number, code: number): number {
  const runs = table + mem.readU32(table, COLLATE_RUNS);
  let low = mem.readU16(table, COLLATE_PAGES + 2048), high = mem.readU32(table, COLLATE_SIZE) - 1;
  if (code < 0x20000) {
    low = mem.readU16(table, COLLATE_PAGES + (code >> 7) * 2);
    high = mem.readU16(table, COLLATE_PAGES + (code >> 7) * 2 + 2);
  }
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (mem.readU32(runs, middle * 8) <= code) low = middle;
    else high = middle - 1;
  }
  return runs + low * 8;
}

function collateList(items: number, at: number, list: number): number {
  const count = mem.readU32(list, 0);
  let left = 0;
  while (left < count) {
    left = left + 1;
    mem.writeU32(items, (at + left) * 4 - 4, mem.readU32(list, left * 4));
  }
  return at + count;
}

/** Writes at `at` the weights of `code` alone, and gives where the next ones go. */
function collateLetter(items: number, at: number, table: number, code: number): number {
  const run = collateRun(table, code), info = mem.readU32(run, 4), kind = info >> 27, low = info & 0x3ffff;
  if (kind === COLLATE_LIST) return collateList(items, at, table + mem.readU32(table, COLLATE_LISTS) + low * 4);
  let weight = 0;
  if (kind === COLLATE_LOOSE) {
    const place = code === 0xffff ? 0x110001 : code === 0xfffd ? 0x110000 : code;
    weight = (mem.readU32(table, COLLATE_HAN_RANK) + mem.readU32(table, COLLATE_HAN_SIZE) + 1 + place) * 512 + COLLATE_PLAIN;
  } else weight = (low + (kind === COLLATE_FLAT ? 0 : code - mem.readU32(run, 0))) * 512 + ((info >> 18) & 511);
  if (weight === 0) return at;
  mem.writeU32(items, at * 4, weight);
  return at + 1;
}

/** The address of the step of a contraction from `state` with `code`, or 0. */
function collateStep(table: number, state: number, code: number): number {
  const steps = table + mem.readU32(table, COLLATE_STEPS), key = state * 0x200000 + code;
  let low = 0, high = mem.readU32(table, COLLATE_STEPS_SIZE);
  while (low < high) {
    const middle = (low + high) >> 1, first = mem.readU32(steps, middle * 12);
    if (key < first) high = middle;
    else if (key >= first + mem.readU16(steps, middle * 12 + 4)) low = middle + 1;
    else return steps + middle * 12;
  }
  return 0;
}

/** The value of a decimal digit of any script, or `COLLATE_NONE`. */
function collateDigit(table: number, code: number): number {
  if (code < 0x80) return code >= 48 && code <= 57 ? code - 48 : COLLATE_NONE;
  const digits = table + mem.readU32(table, COLLATE_DIGITS);
  let low = 0, high = mem.readU32(table, COLLATE_DIGITS_SIZE);
  while (low < high) {
    const middle = (low + high) >> 1, first = mem.readU32(digits, middle * 4);
    if (code < first) high = middle;
    else if (code > first + 9) low = middle + 1;
    else return code - first;
  }
  return COLLATE_NONE;
}

/**
 * Writes a number: the mark of one, how many digits it has and the digits, without the zeros before it; more than 254 digits are more than one
 * number, as in the ICU. Leaves in the head of the items which one comes next.
 */
function collateNumber(items: number, first: number, end: number, to: number, table: number): number {
  let at = first, digit = collateDigit(table, mem.readU32(items, at * 4) >> 8), next = 0, out = to + 2;
  while (digit === 0 && at + 1 < end) {
    next = collateDigit(table, mem.readU32(items, at * 4 + 4) >> 8);
    if (next === COLLATE_NONE) break;
    digit = next;
    at = at + 1;
  }
  while (digit !== COLLATE_NONE && out < to + 256) {
    mem.writeU32(items, out * 4, (digit + 1) * 512 + COLLATE_PLAIN);
    out = out + 1;
    at = at + 1;
    digit = at < end ? collateDigit(table, mem.readU32(items, at * 4) >> 8) : COLLATE_NONE;
  }
  mem.writeU32(items, to * 4, (mem.readU32(table, COLLATE_ZERO) - 1) * 512 + COLLATE_PLAIN);
  mem.writeU32(items, to * 4 + 4, (out - to) * 512 + COLLATE_PLAIN);
  mem.writeU32(items, -12, at);
  return out;
}

/** Writes the longest contraction that starts with `code`, before the item `first`, or the letter alone. Leaves which item comes next as above. */
function collateContraction(items: number, first: number, end: number, to: number, table: number, code: number): number {
  let step = collateStep(table, 0, code), value = 0, next = first, second = 0, at = first, state = step === 0 ? 0 : mem.readU16(step, 6);
  let open = state;
  while (state !== 0 && at < end) {
    const item = mem.readU32(items, at * 4);
    at = at + 1;
    if (item === COLLATE_TAKEN) continue;
    step = collateStep(table, state, item >> 8);
    if (step === 0) break;
    state = mem.readU16(step, 6);
    if (mem.readU32(step, 8) !== 0) {
      value = mem.readU32(step, 8);
      second = item >> 8;
      next = at;
      open = state;
    }
  }
  // Then the marks further on, as long as no other mark of the same class is before them.
  let before = 0;
  at = next;
  while (open !== 0 && at < end) {
    const item = mem.readU32(items, at * 4);
    if (item !== COLLATE_TAKEN) {
      const group = item & 255;
      if (group === 0) break;
      step = before < group ? collateStep(table, open, item >> 8) : 0;
      if (step !== 0 && mem.readU32(step, 8) > 1) {
        value = mem.readU32(step, 8);
        open = mem.readU16(step, 6);
        mem.writeU32(items, at * 4, COLLATE_TAKEN);
      } else before = group;
    }
    at = at + 1;
  }
  mem.writeU32(items, -12, next);
  if (value > 1) return collateList(items, to, table + mem.readU32(table, COLLATE_LISTS) + (value - 2) * 4);
  return collateLetter(items, value === 1 ? collateLetter(items, to, table, second) : to, table, code);
}

/** Writes the weights of the items from `first` to `end` at `from`, or as many as there is room for in `limit`. Leaves which item comes next. */
function ntsc_collate_lay(items: ptr, first: i32, end: i32, from: i32, limit: i32, table: ptr): i32 {
  const numeric = mem.readU32(table, COLLATE_IS_NUMERIC);
  let at = first, to = from;
  while (at < end && to + COLLATE_MOST <= limit) {
    const item = mem.readU32(items, at * 4), code = item >> 8, page = code >> 6;
    if (item === COLLATE_TAKEN) at = at + 1;
    else if (numeric !== 0 && collateDigit(table, code) !== COLLATE_NONE) {
      to = collateNumber(items, at, end, to, table);
      at = mem.readU32(items, -12);
    } else if (page < 2048 && ((mem.readU8(table, COLLATE_STARTERS + (page >> 3)) >> (page & 7)) & 1) !== 0) {
      to = collateContraction(items, at + 1, end, to, table, code);
      at = mem.readU32(items, -12);
    } else {
      to = collateLetter(items, to, table, code);
      at = at + 1;
    }
  }
  mem.writeU32(items, -12, at);
  return to;
}
abi.c(ntsc_collate_lay);

/** The part of a weight that `level` compares: 0 is the letter, 1 the accent, 2 the case and 3 the rest. 0 is nothing to compare. */
function collatePart(table: number, weight: number, level: number): number {
  if (level === 0) return weight >> 9;
  const style = mem.readU32(table, mem.readU32(table, COLLATE_STYLES) + (weight & 511) * 4);
  if (level === 1) return style >> 16;
  if (level === 3) return style & 255;
  return weight < 512 ? 0 : ((style >> 8) & 255) + 1;
}

/** Compares two rows of weights in one level. */
function ntsc_collate_level(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, level: i32, table: ptr): i32 {
  let at = one, to = two, left = 1, right = 1;
  while (left === right && left !== 0) {
    left = 0;
    right = 0;
    while (left === 0 && at < oneEnd) {
      left = collatePart(table, mem.readU32(at, 0), level);
      at = at + 4;
    }
    while (right === 0 && to < twoEnd) {
      right = collatePart(table, mem.readU32(to, 0), level);
      to = to + 4;
    }
  }
  if (left === right) return 0;
  const han = mem.readU32(table, COLLATE_HAN_RANK), last = han + mem.readU32(table, COLLATE_HAN_SIZE);
  if (level !== 0 || left < han || left >= last || right < han || right >= last) return left < right ? COLLATE_BEFORE : COLLATE_AFTER;
  const order = mem.readUsize(table, COLLATE_HAN);
  if (order === 0) return COLLATE_UNKNOWN;
  return mem.readU32(order, (left - han) * 4) < mem.readU32(order, (right - han) * 4) ? COLLATE_BEFORE : COLLATE_AFTER;
}
abi.c(ntsc_collate_level);

/** How many bytes are the same at the start of both. */
function ntsc_collate_same(one: ptr, two: ptr, bytes: i32): i32 {
  let at = 0;
  while (at < bytes && mem.readU8(one, at) === mem.readU8(two, at)) at = at + 1;
  return at;
}
abi.c(ntsc_collate_same);

function collateIsDigit(byte: number): boolean {
  return byte >= 48 && byte <= 57;
}

/** The last place up to `same` where a comparison can start: after a letter of ASCII, at another one, and never inside a number. */
function ntsc_collate_start(text: ptr, same: i32, mode: i32): i32 {
  let at = same;
  while (at > 1) {
    at = at - 1;
    const byte = mem.readU8(text, at);
    if (byte < 0x80 && mem.readU8(text, at - 1) < 0x80 && (mode < COLLATE_NUMERIC || !collateIsDigit(byte))) return at;
  }
  return 0;
}
abi.c(ntsc_collate_start);

/** Where the digits from `at` end. */
function collateDigits(at: number, end: number): number {
  let to = at;
  while (to < end && collateIsDigit(mem.readU8(to, 0))) to = to + 1;
  return to;
}

/** Compares two numbers of ASCII without the zeros before them, or `COLLATE_UNKNOWN` when one can go on in another script or is too long. */
function collateNumbers(one: number, oneEnd: number, two: number, twoEnd: number, oneLimit: number, twoLimit: number): number {
  if ((oneEnd < oneLimit && mem.readU8(oneEnd, 0) > 0xc3) || (twoEnd < twoLimit && mem.readU8(twoEnd, 0) > 0xc3)) return COLLATE_UNKNOWN;
  let at = one, to = two;
  while (at < oneEnd - 1 && mem.readU8(at, 0) === 48) at = at + 1;
  while (to < twoEnd - 1 && mem.readU8(to, 0) === 48) to = to + 1;
  if (oneEnd - at > 254 || twoEnd - to > 254) return COLLATE_UNKNOWN;
  if (oneEnd - at !== twoEnd - to) return oneEnd - at < twoEnd - to ? COLLATE_BEFORE : COLLATE_AFTER;
  while (at < oneEnd) {
    if (mem.readU8(at, 0) !== mem.readU8(to, 0)) return mem.readU8(at, 0) < mem.readU8(to, 0) ? COLLATE_BEFORE : COLLATE_AFTER;
    at = at + 1;
    to = to + 1;
  }
  return 0;
}

/** Which of two numbers comes first. */
function collateSide(one: number, two: number): number {
  return one === two ? 0 : one < two ? COLLATE_BEFORE : COLLATE_AFTER;
}

/** The letter of Latin-1 at `at`, or 0xb7, which is never a simple one. */
function collateLatin(at: number): number {
  const byte = mem.readU8(at, 0);
  return byte < 0x80 ? byte : byte < 0xc4 ? ((byte & 3) << 6) | (mem.readU8(at, 1) & 63) : 0xb7;
}

/**
 * Compares two texts of simple letters: one letter each, with at most one accent. `COLLATE_UNKNOWN` when any other comes before the answer. The table has the
 * rank of the 256 letters and then `accent * 8 + case * 4 + shape + 1` of each one; 127 is not simple.
 */
function ntsc_collate_simple(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, ranks: ptr, mode: i32): i32 {
  const level = mode & 3, numeric = mode >= COLLATE_NUMERIC;
  let at = one, to = two, accents = 0, shapes = 0;
  while (at < oneEnd && to < twoEnd) {
    const left = collateLatin(at), right = collateLatin(to);
    const leftRank = mem.readU8(ranks, left), rightRank = mem.readU8(ranks, right);
    if (leftRank === 127 || rightRank === 127) return COLLATE_UNKNOWN;
    if (numeric) {
      // A raised digit has the rank of the digit, and a number comes before it.
      const zero = mem.readU8(ranks, 48), nine = mem.readU8(ranks, 57);
      if ((left > 127 && leftRank >= zero && leftRank <= nine) || (right > 127 && rightRank >= zero && rightRank <= nine)) return COLLATE_UNKNOWN;
      if (collateIsDigit(left) && collateIsDigit(right)) {
        const oneStop = collateDigits(at, oneEnd), twoStop = collateDigits(to, twoEnd), numbers = collateNumbers(at, oneStop, to, twoStop, oneEnd, twoEnd);
        if (numbers !== 0) return numbers;
        at = oneStop;
        to = twoStop;
        continue;
      }
    }
    if (leftRank !== rightRank) return leftRank < rightRank ? COLLATE_BEFORE : COLLATE_AFTER;
    if (left !== right) {
      const leftMark = mem.readU8(ranks, 256 + left) - 1, rightMark = mem.readU8(ranks, 256 + right) - 1;
      if (accents === 0) accents = collateSide(leftMark >> 3, rightMark >> 3);
      if (shapes === 0) shapes = level === COLLATE_CASE ? collateSide((leftMark >> 2) & 1, (rightMark >> 2) & 1) : collateSide(leftMark & 3, rightMark & 3);
    }
    at = at + (left < 128 ? 1 : 2);
    to = to + (right < 128 ? 1 : 2);
  }
  if (at < oneEnd) return mem.readU8(ranks, collateLatin(at)) === 127 ? COLLATE_UNKNOWN : COLLATE_AFTER;
  if (to < twoEnd) return mem.readU8(ranks, collateLatin(to)) === 127 ? COLLATE_UNKNOWN : COLLATE_BEFORE;
  if (accents !== 0 && (level === COLLATE_ACCENT || level === COLLATE_VARIANT)) return accents;
  return level >= COLLATE_CASE ? shapes : 0;
}
abi.c(ntsc_collate_simple);

/** One more than where the letter with the first different byte starts, before the digits when `mode` is numeric, or 0 when what is before it can matter. */
function ntsc_collate_first(text: ptr, same: i32, mode: i32): i32 {
  let at = same;
  while (at > 0 && (mem.readU8(text, at) & 0xc0) === 0x80) at = at - 1;
  if (mode >= COLLATE_NUMERIC) while (at > 0 && collateIsDigit(mem.readU8(text, at - 1))) at = at - 1;
  if (at === 0 || mem.readU8(text, at - 1) < 0x80) return at + 1;
  return at > 1 && (mem.readU8(text, at - 2) & 0xfe) === 0xc2 ? at + 1 : 0;
}
abi.c(ntsc_collate_first);
