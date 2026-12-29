// DEFLATE (RFC 1951) read one byte at a time, so that only its window of 32 KB is in memory. What it reads comes from the network: every length is checked.

/** A canonical Huffman code: how many symbols there are of each length, and the symbols in order. */
interface Code { readonly counts: Uint16Array; readonly symbols: Uint16Array }

const LENGTH_BASE: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE: readonly number[] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_BITS: readonly number[] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER: readonly number[] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const LONGEST = 15, WINDOW = 32768;

function codeOf(lengths: Uint8Array): Code {
  const counts = new Uint16Array(LONGEST + 1), starts = new Uint16Array(LONGEST + 2), symbols = new Uint16Array(lengths.length);
  for (const length of lengths) if (length !== 0) counts[length] = (counts[length] ?? 0) + 1;
  let free = 1;
  for (let length = 1; length <= LONGEST; length++) {
    free = free * 2 - (counts[length] ?? 0);
    if (free < 0) throw new Error("the code of the compressed text is not right");
    starts[length + 1] = (starts[length] ?? 0) + (counts[length] ?? 0);
  }
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    const length = lengths[symbol] ?? 0;
    if (length === 0) continue;
    const at = starts[length] ?? 0;
    symbols[at] = symbol;
    starts[length] = at + 1;
  }
  return { counts, symbols };
}

function fixedLengths(): Uint8Array {
  const lengths = new Uint8Array(288).fill(8);
  lengths.fill(9, 144, 256).fill(7, 256, 280);
  return lengths;
}

export class Inflate {
  private readonly window = new Uint8Array(WINDOW);
  private written = 0;
  private bits = 0;
  private held = 0;
  private copy = 0;
  private distance = 0;
  private stored = 0;
  private literals: Code | null = null;
  private distances: Code | null = null;
  private last = false;

  constructor(private readonly bytes: Uint8Array, private at: number, private readonly end: number) {}

  /** The next byte. Throws when there is none. */
  next(): number {
    for (;;) {
      if (this.copy > 0) {
        this.copy--;
        return this.put(this.window[(this.written - this.distance) & (WINDOW - 1)] ?? 0);
      }
      if (this.stored > 0) {
        this.stored--;
        return this.put(this.byte());
      }
      const { literals, distances } = this;
      if (literals === null || distances === null) {
        this.block();
        continue;
      }
      const symbol = this.symbol(literals);
      if (symbol < 256) return this.put(symbol);
      if (symbol === 256) {
        this.literals = null;
        continue;
      }
      const length = symbol - 257;
      if (length >= LENGTH_BASE.length) throw new Error("the compressed text has a length that does not exist");
      this.copy = (LENGTH_BASE[length] ?? 0) + this.take(LENGTH_BITS[length] ?? 0);
      const far = this.symbol(distances);
      if (far >= DISTANCE_BASE.length) throw new Error("the compressed text has a distance that does not exist");
      this.distance = (DISTANCE_BASE[far] ?? 0) + this.take(DISTANCE_BITS[far] ?? 0);
      if (this.distance > this.written) throw new Error("the compressed text copies from before its start");
    }
  }

  private put(byte: number): number {
    this.window[this.written & (WINDOW - 1)] = byte;
    this.written++;
    return byte;
  }
  private byte(): number {
    if (this.at >= this.end) throw new Error("the compressed text ended before its time");
    return this.bytes[this.at++] ?? 0;
  }
  private take(count: number): number {
    while (this.held < count) {
      this.bits |= this.byte() << this.held;
      this.held += 8;
    }
    const value = this.bits & ((1 << count) - 1);
    this.bits >>>= count;
    this.held -= count;
    return value;
  }

  private symbol(code: Code): number {
    let value = 0, first = 0, index = 0;
    for (let length = 1; length <= LONGEST; length++) {
      value |= this.take(1);
      const count = code.counts[length] ?? 0;
      if (value - count < first) return code.symbols[index + (value - first)] ?? 0;
      index += count;
      first = (first + count) << 1;
      value <<= 1;
    }
    throw new Error("the compressed text has a code that does not exist");
  }

  private block(): void {
    if (this.last) throw new Error("the compressed text ended before its time");
    this.last = this.take(1) === 1;
    const kind = this.take(2);
    if (kind === 0) {
      this.bits = 0;
      this.held = 0;
      const length = this.byte() | (this.byte() << 8), check = this.byte() | (this.byte() << 8);
      if (length !== (~check & 0xffff)) throw new Error("the compressed text has a block of the wrong length");
      this.stored = length;
    } else if (kind === 1) {
      this.literals = codeOf(fixedLengths());
      this.distances = codeOf(new Uint8Array(30).fill(5));
    } else if (kind === 2) this.codes();
    else throw new Error("the compressed text has a block of a kind that does not exist");
  }

  private codes(): void {
    const literals = this.take(5) + 257, distances = this.take(5) + 1, given = this.take(4) + 4;
    const short = new Uint8Array(19);
    for (let at = 0; at < given; at++) short[ORDER[at] ?? 0] = this.take(3);
    const code = codeOf(short), lengths = new Uint8Array(literals + distances);
    for (let at = 0; at < lengths.length;) {
      const symbol = this.symbol(code);
      if (symbol < 16) {
        lengths[at++] = symbol;
        continue;
      }
      if (symbol === 16 && at === 0) throw new Error("the compressed text repeats a length before the first");
      const value = symbol === 16 ? lengths[at - 1] ?? 0 : 0, times = symbol === 16 ? 3 + this.take(2) : symbol === 17 ? 3 + this.take(3) : 11 + this.take(7);
      if (at + times > lengths.length) throw new Error("the compressed text has more lengths than it said");
      lengths.fill(value, at, at + times);
      at += times;
    }
    this.literals = codeOf(lengths.subarray(0, literals));
    this.distances = codeOf(lengths.subarray(literals));
  }
}
