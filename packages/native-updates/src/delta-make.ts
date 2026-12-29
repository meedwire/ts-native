// Finds what changed between two files. Only who publishes runs this.
import { HEADER, MAGIC } from "./delta.ts";

/** The bytes in a row that name a place of the old file, and the fewest that make a place worth jumping to. */
const SEED = 8, WORTH = 24;

class Bytes {
  private bytes = new Uint8Array(65536);
  length = 0;
  push(byte: number): void {
    if (this.length === this.bytes.length) {
      const more = new Uint8Array(this.length * 2);
      more.set(this.bytes);
      this.bytes = more;
    }
    this.bytes[this.length++] = byte;
  }
  number(value: number): void {
    let left = value;
    while (left >= 128) {
      this.push(left % 128 + 128);
      left = Math.floor(left / 128);
    }
    this.push(left);
  }
  done(): Uint8Array { return this.bytes.subarray(0, this.length); }
}

function seedAt(bytes: Uint8Array, at: number, bits: number): number {
  const low = (bytes[at] ?? 0) | (bytes[at + 1] ?? 0) << 8 | (bytes[at + 2] ?? 0) << 16 | (bytes[at + 3] ?? 0) << 24;
  const high = (bytes[at + 4] ?? 0) | (bytes[at + 5] ?? 0) << 8 | (bytes[at + 6] ?? 0) << 16 | (bytes[at + 7] ?? 0) << 24;
  return (Math.imul(low, 0x9e3779b1) ^ Math.imul(high ^ (low >>> 15), 0x85ebca77)) >>> (32 - bits);
}

/** `deflate` compresses, without a header. */
export function makeDelta(old: Uint8Array, now: Uint8Array, deflate: (bytes: Uint8Array) => Uint8Array): Uint8Array {
  const steps = new Bytes(), changes = new Bytes(), fresh = new Bytes();
  const bits = Math.min(24, Math.max(10, Math.ceil(Math.log2(old.length + 1))));
  // The last place of each seed. What repeats a lot (zeros) is found by going on from where the piece before ended.
  const places = new Int32Array(2 ** bits).fill(-1);
  for (let at = old.length - SEED; at >= 0; at--) places[seedAt(old, at, bits)] = at;

  let equal = 0, other: number[] = [];
  const flush = (): void => {
    if (equal + other.length === 0) return;
    changes.number(equal);
    changes.number(other.length);
    for (const byte of other) changes.push(byte);
    equal = 0;
    other = [];
  };
  const correct = (change: number): void => {
    if (change === 0) {
      if (other.length > 0) flush();
      equal++;
    } else other.push(change);
  };

  /** How many bytes in a row are equal, from two places. */
  const same = (inOld: number, inNow: number): number => {
    let count = 0;
    while (inOld + count < old.length && inNow + count < now.length && old[inOld + count] === now[inNow + count]) count++;
    return count;
  };
  /** How far it is worth correcting from two places: while what is equal pays for what is not. */
  const reach = (inOld: number, inNow: number): number => {
    let score = 0, best = 0, length = 0;
    const most = Math.min(old.length - inOld, now.length - inNow);
    for (let at = 0; at < most; at++) {
      score += old[inOld + at] === now[inNow + at] ? 1 : -1;
      if (score > best) { best = score; length = at + 1; }
      else if (score < best - 64) break;
    }
    return length;
  };

  let done = 0, place = 0;
  while (done < now.length) {
    const corrected = reach(place, done);
    for (let at = 0; at < corrected; at++) correct(((now[done + at] ?? 0) - (old[place + at] ?? 0)) & 255);
    done += corrected;
    place += corrected;
    // The next place worth jumping to.
    let at = done, next = -1;
    for (; at + SEED <= now.length; at++) {
      // The place where this one goes on, after bytes that were changed one for one.
      const straight = place + (at - done);
      if (straight < old.length && same(straight, at) >= WORTH) { next = straight; break; }
      const found = places[seedAt(now, at, bits)] ?? -1;
      if (found >= 0 && same(found, at) >= WORTH) { next = found; break; }
    }
    if (next < 0) at = now.length;
    // What comes before the jump may be of the new place too.
    while (next > 0 && at > done && old[next - 1] === now[at - 1]) { next--; at--; }
    for (let one = done; one < at; one++) fresh.push(now[one] ?? 0);
    const jump = next < 0 ? 0 : next - place;
    steps.number(corrected);
    steps.number(at - done);
    steps.number(jump >= 0 ? jump * 2 : -jump * 2 - 1);
    done = at;
    place += jump;
  }
  flush();
  const parts = [steps, changes, fresh].map((part) => deflate(part.done()));
  const made = new Uint8Array(HEADER + parts.reduce((sum, part) => sum + part.length, 0));
  made.set(MAGIC);
  let at = HEADER;
  for (const [index, part] of parts.entries()) {
    new DataView(made.buffer).setUint32(MAGIC.length + index * 4, part.length, true);
    made.set(part, at);
    at += part.length;
  }
  return made;
}
