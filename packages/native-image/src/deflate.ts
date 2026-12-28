// A zlib stream (RFC 1950/1951): LZ77 with a short hash chain, and for each block of symbols its own Huffman codes.
import { adler32 } from "./checksum.ts";
import { CODE_LENGTH_ORDER, DIST_BASE, DIST_EXTRA, LENGTH_BASE, LENGTH_EXTRA } from "./inflate.ts";
import { zeroTable } from "./jpeg-tables.ts";

const WINDOW = 32768;
const HASH_SIZE = 1 << 15;
/** How many earlier places with the same three bytes are tried. */
const CHAIN = 4;
const BLOCK = 32768;

/** Bytes to write to, which doubles when it fills. */
export class Output {
  bytes: Uint8Array;
  length = 0;
  bits = 0;
  held = 0;

  constructor(room: number) {
    this.bytes = new Uint8Array(Math.max(64, room));
  }

  byte(value: number): void {
    if (this.length === this.bytes.length) {
      const larger = new Uint8Array(this.length * 2);
      larger.set(this.bytes);
      this.bytes = larger;
    }
    this.bytes[this.length] = value;
    this.length += 1;
  }

  append(data: Uint8Array): void {
    let room = this.bytes.length;
    while (room < this.length + data.length) room *= 2;
    if (room !== this.bytes.length) {
      const larger = new Uint8Array(room);
      larger.set(this.bytes);
      this.bytes = larger;
    }
    this.bytes.set(data, this.length);
    this.length += data.length;
  }

  /** `count` bits (at most 16) from the low one. */
  put(value: number, count: number): void {
    this.bits |= value << this.held;
    this.held += count;
    while (this.held >= 8) {
      this.byte(this.bits & 255);
      this.bits >>>= 8;
      this.held -= 8;
    }
  }

  align(): void {
    if (this.held > 0) this.put(0, 8 - this.held);
  }

  done(): Uint8Array {
    return this.bytes.subarray(0, this.length);
  }
}

/** Huffman code lengths of at most `limit` bits for symbols seen `counts` times. */
function codeLengths(counts: number[], limit: number): number[] {
  const lengths = zeroTable(counts.length);
  const used: number[] = [];
  for (let i = 0; i < counts.length; i++) if ((counts[i] ?? 0) > 0) used.push(i);
  // A code needs two symbols to be complete.
  for (let i = 0; used.length < 2; i++) if (!used.includes(i)) used.push(i);
  used.sort((a, b) => (counts[a] ?? 0) - (counts[b] ?? 0) || a - b);
  // The tree, from two queues already in order: the leaves and the nodes made.
  const weight: number[] = used.map((symbol) => Math.max(1, counts[symbol] ?? 0)), parent = zeroTable(used.length * 2);
  const leaves = used.length;
  let leaf = 0, node = leaves;
  for (let made = leaves; made < leaves * 2 - 1; made++) {
    let sum = 0;
    for (let child = 0; child < 2; child++) {
      const isLeaf = leaf < leaves && (node >= made || (weight[leaf] ?? 0) <= (weight[node] ?? 0));
      const picked = isLeaf ? leaf : node;
      if (isLeaf) leaf += 1;
      else node += 1;
      sum += weight[picked] ?? 0;
      parent[picked] = made;
    }
    weight.push(sum);
  }
  const depth = zeroTable(leaves * 2), perLength = zeroTable(limit + 1);
  for (let i = leaves * 2 - 3; i >= 0; i--) depth[i] = (depth[parent[i] ?? 0] ?? 0) + 1;
  for (let i = 0; i < leaves; i++) {
    const long = Math.min(limit, depth[i] ?? 0);
    perLength[long] = (perLength[long] ?? 0) + 1;
  }
  // Cutting at the limit left more codes than fit: push leaves down until they do.
  let total = 0;
  for (let length = 1; length <= limit; length++) total += (perLength[length] ?? 0) * (1 << (limit - length));
  while (total > 1 << limit) {
    let length = limit - 1;
    while ((perLength[length] ?? 0) === 0) length -= 1;
    perLength[length] = (perLength[length] ?? 0) - 1;
    perLength[length + 1] = (perLength[length + 1] ?? 0) + 2;
    perLength[limit] = (perLength[limit] ?? 0) - 1;
    total -= 1;
  }
  // The rarest symbols get the longest codes.
  let at = 0;
  for (let length = limit; length >= 1; length--) {
    for (let i = perLength[length] ?? 0; i > 0; i--) {
      lengths[used[at] ?? 0] = length;
      at += 1;
    }
  }
  return lengths;
}

/** The canonical codes of those lengths, with their bits reversed, as a stream of low bits first wants them. */
function reversedCodes(lengths: number[]): number[] {
  const perLength = zeroTable(16), next = zeroTable(16), codes = zeroTable(lengths.length);
  for (const length of lengths) perLength[length] = (perLength[length] ?? 0) + 1;
  perLength[0] = 0;
  for (let length = 1; length < 16; length++) next[length] = ((next[length - 1] ?? 0) + (perLength[length - 1] ?? 0)) * 2;
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    const length = lengths[symbol] ?? 0;
    if (length === 0) continue;
    const code = next[length] ?? 0;
    next[length] = code + 1;
    let reversed = 0;
    for (let bit = 0; bit < length; bit++) reversed |= ((code >> bit) & 1) << (length - 1 - bit);
    codes[symbol] = reversed;
  }
  return codes;
}

/** The symbols of a block: a literal byte, or a length and a distance. */
class Block {
  /** The byte, or the length of a match. */
  values = zeroTable(BLOCK);
  /** 0 for a literal. */
  distances = zeroTable(BLOCK);
  size = 0;
  literalCounts = zeroTable(286);
  distanceCounts = zeroTable(30);
}

function lengthSlot(length: number): number {
  let slot = 28;
  while ((LENGTH_BASE[slot] ?? 0) > length) slot -= 1;
  return slot;
}

function distanceSlot(distance: number): number {
  let slot = 29;
  while ((DIST_BASE[slot] ?? 0) > distance) slot -= 1;
  return slot;
}

function writeBlock(out: Output, block: Block, isLast: boolean): void {
  block.literalCounts[256] = 1;
  const literalLengths = codeLengths(block.literalCounts, 15), distanceLengths = codeLengths(block.distanceCounts, 15);
  let literals = 286, distances = 30;
  while (literals > 257 && (literalLengths[literals - 1] ?? 0) === 0) literals -= 1;
  while (distances > 1 && (distanceLengths[distances - 1] ?? 0) === 0) distances -= 1;
  // The two lists of lengths go as one, with runs as symbols 16 to 18.
  const all: number[] = literalLengths.slice(0, literals).concat(distanceLengths.slice(0, distances));
  const symbols: number[] = [], extras: number[] = [], counts = zeroTable(19);
  const push = (symbol: number, extra: number): void => {
    symbols.push(symbol);
    extras.push(extra);
    counts[symbol] = (counts[symbol] ?? 0) + 1;
  };
  for (let at = 0; at < all.length; ) {
    const value = all[at] ?? 0;
    let run = 1;
    while (at + run < all.length && all[at + run] === value) run += 1;
    at += run;
    if (value === 0) {
      while (run >= 11) {
        const take = Math.min(run, 138);
        push(18, take - 11);
        run -= take;
      }
      if (run >= 3) {
        push(17, run - 3);
        run = 0;
      }
    } else {
      push(value, 0);
      run -= 1;
      while (run >= 3) {
        const take = Math.min(run, 6);
        push(16, take - 3);
        run -= take;
      }
    }
    for (; run > 0; run--) push(value, 0);
  }
  const lengthLengths = codeLengths(counts, 7), lengthCodes = reversedCodes(lengthLengths);
  let sent = 19;
  while (sent > 4 && (lengthLengths[CODE_LENGTH_ORDER[sent - 1] ?? 0] ?? 0) === 0) sent -= 1;
  out.put(isLast ? 1 : 0, 1);
  out.put(2, 2);
  out.put(literals - 257, 5);
  out.put(distances - 1, 5);
  out.put(sent - 4, 4);
  for (let i = 0; i < sent; i++) out.put(lengthLengths[CODE_LENGTH_ORDER[i] ?? 0] ?? 0, 3);
  for (let i = 0; i < symbols.length; i++) {
    const symbol = symbols[i] ?? 0;
    out.put(lengthCodes[symbol] ?? 0, lengthLengths[symbol] ?? 0);
    if (symbol === 16) out.put(extras[i] ?? 0, 2);
    else if (symbol === 17) out.put(extras[i] ?? 0, 3);
    else if (symbol === 18) out.put(extras[i] ?? 0, 7);
  }
  const literalCodes = reversedCodes(literalLengths), distanceCodes = reversedCodes(distanceLengths);
  const size = block.size, values = block.values, found = block.distances;
  for (let i = 0; i < size; i++) {
    const value = values[i] ?? 0, distance = found[i] ?? 0;
    if (distance === 0) {
      out.put(literalCodes[value] ?? 0, literalLengths[value] ?? 0);
      continue;
    }
    const slot = lengthSlot(value);
    out.put(literalCodes[257 + slot] ?? 0, literalLengths[257 + slot] ?? 0);
    out.put(value - (LENGTH_BASE[slot] ?? 0), LENGTH_EXTRA[slot] ?? 0);
    const far = distanceSlot(distance);
    out.put(distanceCodes[far] ?? 0, distanceLengths[far] ?? 0);
    out.put(distance - (DIST_BASE[far] ?? 0), DIST_EXTRA[far] ?? 0);
  }
  out.put(literalCodes[256] ?? 0, literalLengths[256] ?? 0);
  block.size = 0;
  for (let i = 0; i < 286; i++) block.literalCounts[i] = 0;
  for (let i = 0; i < 30; i++) block.distanceCounts[i] = 0;
}

export function deflateZlib(input: Uint8Array): Uint8Array {
  const length = input.length;
  const out = new Output(length >> 1);
  out.byte(0x78);
  out.byte(0x9c);
  // Positions plus one, so 0 is "none".
  const head = zeroTable(HASH_SIZE), previous = zeroTable(WINDOW);
  const block = new Block();
  const insert = (at: number): number => {
    const hash = ((input[at] ?? 0) * 1024 ^ (input[at + 1] ?? 0) * 32 ^ (input[at + 2] ?? 0)) & (HASH_SIZE - 1);
    const before = head[hash] ?? 0;
    previous[at & (WINDOW - 1)] = before;
    head[hash] = at + 1;
    return before;
  };
  let at = 0;
  while (at < length) {
    let best = 0, distance = 0;
    if (at + 2 < length) {
      let candidate = insert(at) - 1;
      const most = Math.min(258, length - at);
      for (let tries = 0; tries < CHAIN && candidate >= 0 && at - candidate <= WINDOW && best < most; tries++) {
        if (input[candidate + best] === input[at + best]) {
          let size = 0;
          while (size < most && input[candidate + size] === input[at + size]) size += 1;
          if (size > best) {
            best = size;
            distance = at - candidate;
          }
        }
        const next = (previous[candidate & (WINDOW - 1)] ?? 0) - 1;
        // A slot written again by a later position ends the chain.
        candidate = next < candidate ? next : -1;
      }
    }
    if (best >= 4 || (best === 3 && distance < 4096)) {
      block.values[block.size] = best;
      block.distances[block.size] = distance;
      const symbol = 257 + lengthSlot(best), far = distanceSlot(distance);
      block.literalCounts[symbol] = (block.literalCounts[symbol] ?? 0) + 1;
      block.distanceCounts[far] = (block.distanceCounts[far] ?? 0) + 1;
      // Long runs are not hashed byte by byte.
      const end = at + best;
      if (best <= 32) for (let inside = at + 1; inside < end && inside + 2 < length; inside++) insert(inside);
      at = end;
    } else {
      const byte = input[at] ?? 0;
      block.values[block.size] = byte;
      block.distances[block.size] = 0;
      block.literalCounts[byte] = (block.literalCounts[byte] ?? 0) + 1;
      at += 1;
    }
    block.size += 1;
    if (block.size === BLOCK && at < length) writeBlock(out, block, false);
  }
  writeBlock(out, block, true);
  out.align();
  const sum = adler32(input);
  out.byte(sum >>> 24);
  out.byte((sum >>> 16) & 255);
  out.byte((sum >>> 8) & 255);
  out.byte(sum & 255);
  return out.done();
}
