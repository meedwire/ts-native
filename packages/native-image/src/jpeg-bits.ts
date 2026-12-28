// The entropy coded data of a scan: bytes to bits, undoing the FF 00 stuffing, and the Huffman codes.
import { imageError } from "./image.ts";
import { zeroTable } from "./jpeg-tables.ts";

const FAST_BITS = 9;

export class HuffmanTable {
  /** `symbol << 4 | length` for codes up to FAST_BITS, or 0. */
  fast = zeroTable(1 << FAST_BITS);
  /** The first code longer than each length, left aligned to 16 bits. */
  limit = zeroTable(17);
  offset = zeroTable(17);
  symbols: number[] = [];

  /** `counts` is where the 16 counts begin, followed by the symbols. */
  constructor(bytes: Uint8Array, counts: number, total: number) {
    for (let i = 0; i < total; i++) this.symbols.push(bytes[counts + 16 + i] ?? 0);
    let code = 0, index = 0;
    for (let length = 1; length <= 16; length++) {
      const count = bytes[counts + length - 1] ?? 0;
      this.offset[length] = index - code;
      if (code + count > 1 << length) throw imageError("JPEG: oversubscribed Huffman table");
      for (let i = 0; i < count; i++) {
        if (length <= FAST_BITS) {
          const entry = (this.symbols[index] ?? 0) * 16 + length, from = code << (FAST_BITS - length);
          for (let slot = 0; slot < 1 << (FAST_BITS - length); slot++) this.fast[from + slot] = entry;
        }
        code += 1;
        index += 1;
      }
      this.limit[length] = code * (1 << (16 - length));
      code *= 2;
    }
  }
}

export class BitReader {
  bytes: Uint8Array;
  at: number;
  bits = 0;
  held = 0;
  /** How many of the bits held are zeros put after the end of the data; reading one of them means it was cut. */
  padding = 0;

  constructor(bytes: Uint8Array, at: number) {
    this.bytes = bytes;
    this.at = at;
  }

  /** At least 16 bits held. A marker ends the data: from there on the bits are zeros, counted in `padding`. */
  fill(): void {
    while (this.held <= 16) {
      let byte = 0;
      const at = this.at;
      if (at < this.bytes.length) {
        byte = this.bytes[at] ?? 0;
        if (byte !== 255) this.at = at + 1;
        else if (this.bytes[at + 1] === 0) this.at = at + 2;
        else {
          byte = 0;
          this.padding += 8;
        }
      } else this.padding += 8;
      this.bits = ((this.bits << 8) | byte) & 0xffffff;
      this.held += 8;
    }
  }

  /** `count` bits, at most 16. */
  receive(count: number): number {
    if (count === 0) return 0;
    if (this.held < count) this.fill();
    this.held -= count;
    return (this.bits >>> this.held) & ((1 << count) - 1);
  }

  decode(table: HuffmanTable): number {
    if (this.held < 16) this.fill();
    const entry = table.fast[(this.bits >>> (this.held - FAST_BITS)) & ((1 << FAST_BITS) - 1)] ?? 0;
    if (entry !== 0) {
      this.held -= entry & 15;
      return entry >> 4;
    }
    const next = (this.bits >>> (this.held - 16)) & 0xffff;
    for (let length = FAST_BITS + 1; length <= 16; length++) {
      if (next < (table.limit[length] ?? 0)) {
        this.held -= length;
        return table.symbols[(table.offset[length] ?? 0) + (next >> (16 - length))] ?? 0;
      }
    }
    throw imageError("JPEG: invalid Huffman code");
  }

  /** `size` bits as the signed value they stand for (F.2.2.1). */
  signed(size: number): number {
    const value = this.receive(size);
    return size > 0 && value < 1 << (size - 1) ? value - (1 << size) + 1 : value;
  }

  check(): void {
    if (this.padding > this.held) throw imageError("JPEG: truncated data");
  }

  /** The end of a restart interval: the marker RSTn must be next. */
  restart(expected: number): void {
    this.check();
    const bytes = this.bytes;
    let at = this.at;
    while (bytes[at] === 255 && bytes[at + 1] === 255) at += 1;
    if (bytes[at] !== 255 || bytes[at + 1] !== 208 + expected) throw imageError("JPEG: missing restart marker");
    this.at = at + 2;
    this.bits = 0;
    this.held = 0;
    this.padding = 0;
  }
}
