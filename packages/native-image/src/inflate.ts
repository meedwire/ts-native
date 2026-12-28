// DEFLATE (RFC 1951) inside a zlib stream (RFC 1950), into a buffer whose size the caller knows: nothing grows, so a bomb
// cannot make it allocate.
import { imageError } from "./image.ts";

const FAST_BITS = 10;
const FAST_SIZE = 1 << FAST_BITS;

export const LENGTH_BASE: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
export const LENGTH_EXTRA: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
export const DIST_BASE: readonly number[] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
export const DIST_EXTRA: readonly number[] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/** The order in which a dynamic block gives the lengths of the code that codes the lengths. */
export const CODE_LENGTH_ORDER: readonly number[] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A canonical Huffman code: a table for codes up to FAST_BITS and the counts for the longer ones. */
class Codes {
  /** `symbol << 4 | length`, or 0 for a longer (or missing) code. */
  fast: number[] = [];
  count: number[] = [];
  symbols: number[] = [];

  constructor() {
    for (let i = 0; i < FAST_SIZE; i++) this.fast.push(0);
    for (let i = 0; i < 16; i++) this.count.push(0);
    for (let i = 0; i < 320; i++) this.symbols.push(0);
  }

  build(lengths: number[], from: number, size: number): void {
    const count = this.count, fast = this.fast, symbols = this.symbols;
    for (let i = 0; i < 16; i++) count[i] = 0;
    for (let i = 0; i < FAST_SIZE; i++) fast[i] = 0;
    for (let i = 0; i < size; i++) {
      const length = lengths[from + i] ?? 0;
      count[length] = (count[length] ?? 0) + 1;
    }
    count[0] = 0;
    let left = 1;
    const offsets: number[] = [0, 0], next: number[] = [0];
    let code = 0;
    for (let length = 1; length < 16; length++) {
      left = left * 2 - (count[length] ?? 0);
      if (left < 0) throw imageError("deflate: oversubscribed Huffman code");
      offsets.push((offsets[length] ?? 0) + (count[length] ?? 0));
      code = (code + (count[length - 1] ?? 0)) * 2;
      next.push(code);
    }
    for (let symbol = 0; symbol < size; symbol++) {
      const length = lengths[from + symbol] ?? 0;
      if (length === 0) continue;
      const at = offsets[length] ?? 0;
      symbols[at] = symbol;
      offsets[length] = at + 1;
      const value = next[length] ?? 0;
      next[length] = value + 1;
      if (length > FAST_BITS) continue;
      let reversed = 0;
      for (let bit = 0; bit < length; bit++) reversed |= ((value >> bit) & 1) << (length - 1 - bit);
      for (let slot = reversed; slot < FAST_SIZE; slot += 1 << length) fast[slot] = (symbol << 4) | length;
    }
  }
}

class Inflater {
  input: Uint8Array;
  output: Uint8Array;
  at = 0;
  end: number;
  written = 0;
  bits = 0;
  held = 0;
  literals = new Codes();
  distances = new Codes();
  lengths: number[] = [];

  constructor(input: Uint8Array, output: Uint8Array) {
    this.input = input;
    this.output = output;
    this.end = input.length;
    for (let i = 0; i < 320; i++) this.lengths.push(0);
  }

  /** Makes `held` at least `count` (at most 24) while there is input. */
  fill(count: number): void {
    while (this.held < count && this.at < this.end) {
      this.bits |= (this.input[this.at] ?? 0) << this.held;
      this.held += 8;
      this.at += 1;
    }
  }

  drop(count: number): void {
    if (count > this.held) throw imageError("deflate: truncated data");
    this.bits >>>= count;
    this.held -= count;
  }

  take(count: number): number {
    this.fill(count);
    const value = this.bits & ((1 << count) - 1);
    this.drop(count);
    return value;
  }

  decode(codes: Codes): number {
    this.fill(15);
    const entry = codes.fast[this.bits & (FAST_SIZE - 1)] ?? 0;
    if (entry !== 0) {
      this.drop(entry & 15);
      return entry >> 4;
    }
    let code = 0, first = 0, index = 0;
    for (let length = 1; length < 16; length++) {
      code |= this.take(1);
      const count = codes.count[length] ?? 0;
      if (code - first < count) return codes.symbols[index + code - first] ?? 0;
      index += count;
      first = (first + count) * 2;
      code *= 2;
    }
    throw imageError("deflate: invalid Huffman code");
  }

  stored(): void {
    this.drop(this.held & 7);
    const length = this.take(16);
    if ((length ^ 0xffff) !== this.take(16)) throw imageError("deflate: invalid stored block");
    // The bytes already taken into `bits` go back.
    this.at -= this.held >> 3;
    this.bits = 0;
    this.held = 0;
    if (this.at + length > this.end) throw imageError("deflate: truncated data");
    if (this.written + length > this.output.length) throw imageError("deflate: more data than the image holds");
    this.output.set(this.input.subarray(this.at, this.at + length), this.written);
    this.at += length;
    this.written += length;
  }

  fixedCodes(): void {
    const lengths = this.lengths;
    for (let i = 0; i < 288; i++) lengths[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
    this.literals.build(lengths, 0, 288);
    for (let i = 0; i < 30; i++) lengths[i] = 5;
    this.distances.build(lengths, 0, 30);
  }

  dynamicCodes(): void {
    const literalCount = this.take(5) + 257, distanceCount = this.take(5) + 1, codeCount = this.take(4) + 4;
    if (literalCount > 286 || distanceCount > 30) throw imageError("deflate: invalid code counts");
    const lengths = this.lengths;
    for (let i = 0; i < 19; i++) lengths[i] = 0;
    for (let i = 0; i < codeCount; i++) lengths[CODE_LENGTH_ORDER[i] ?? 0] = this.take(3);
    this.distances.build(lengths, 0, 19);
    const total = literalCount + distanceCount;
    let at = 0;
    while (at < total) {
      const symbol = this.decode(this.distances);
      if (symbol < 16) {
        lengths[at] = symbol;
        at += 1;
        continue;
      }
      let value = 0, repeat = 0;
      if (symbol === 16) {
        if (at === 0) throw imageError("deflate: repeat with nothing before");
        value = lengths[at - 1] ?? 0;
        repeat = 3 + this.take(2);
      } else repeat = symbol === 17 ? 3 + this.take(3) : 11 + this.take(7);
      if (at + repeat > total) throw imageError("deflate: too many code lengths");
      for (; repeat > 0; repeat--) {
        lengths[at] = value;
        at += 1;
      }
    }
    if ((lengths[256] ?? 0) === 0) throw imageError("deflate: no end-of-block code");
    this.literals.build(lengths, 0, literalCount);
    this.distances.build(lengths, literalCount, distanceCount);
  }

  compressed(): void {
    const output = this.output, size = output.length, literals = this.literals, distances = this.distances;
    let written = this.written;
    for (;;) {
      const symbol = this.decode(literals);
      if (symbol < 256) {
        if (written >= size) throw imageError("deflate: more data than the image holds");
        output[written] = symbol;
        written += 1;
        continue;
      }
      if (symbol === 256) break;
      const slot = symbol - 257;
      if (slot >= 29) throw imageError("deflate: invalid length symbol");
      const length = (LENGTH_BASE[slot] ?? 0) + this.take(LENGTH_EXTRA[slot] ?? 0);
      const code = this.decode(distances);
      if (code >= 30) throw imageError("deflate: invalid distance symbol");
      const distance = (DIST_BASE[code] ?? 0) + this.take(DIST_EXTRA[code] ?? 0);
      if (distance > written) throw imageError("deflate: distance before the start");
      if (written + length > size) throw imageError("deflate: more data than the image holds");
      const from = written - distance, end = written + length;
      if (length > 8 && distance >= length) {
        output.copyWithin(written, from, from + length);
        written = end;
      } else {
        for (; written < end; written++) output[written] = output[written - distance] ?? 0;
      }
    }
    this.written = written;
  }

  run(): void {
    let isLast = 0;
    while (isLast === 0) {
      isLast = this.take(1);
      const type = this.take(2);
      if (type === 0) this.stored();
      else if (type === 1) {
        this.fixedCodes();
        this.compressed();
      } else if (type === 2) {
        this.dynamicCodes();
        this.compressed();
      } else throw imageError("deflate: invalid block type");
    }
  }
}

/** Fills `output` exactly from the zlib stream; the Adler-32 is not checked (the PNG chunks carry their own CRC). */
export function inflateZlib(input: Uint8Array, output: Uint8Array): void {
  const method = input[0] ?? 0, flags = input[1] ?? 0;
  if (input.length < 2 || (method & 15) !== 8 || (method >> 4) > 7 || (method * 256 + flags) % 31 !== 0 || (flags & 32) !== 0) {
    throw imageError("deflate: not a zlib stream");
  }
  const inflater = new Inflater(input, output);
  inflater.at = 2;
  inflater.run();
  if (inflater.written !== output.length) throw imageError("deflate: less data than the image needs");
}
