import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { applyDelta, type Old } from "./delta.ts";
import { makeDelta } from "./delta-make.ts";
import { Inflate } from "./inflate.ts";

function dice(seed: number): (most: number) => number {
  let state = seed >>> 0;
  return (most) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * most);
  };
}
/** Bytes with repetition, as a program has: `kinds` says how many different ones. */
function bytes(length: number, kinds: number, roll: (most: number) => number): Uint8Array {
  const made = new Uint8Array(length);
  for (let at = 0; at < length;) {
    if (at > 100 && roll(4) === 0) {
      const from = roll(at - 50), count = Math.min(roll(200), length - at, at - from);
      made.copyWithin(at, from, from + count);
      at += count;
    } else made[at++] = roll(kinds);
  }
  return made;
}
/** The same file after somebody changed it: pieces in, out, moved, and addresses that changed inside. */
function changed(old: Uint8Array, roll: (most: number) => number): Uint8Array {
  let parts = [old];
  const all = (): Uint8Array => Buffer.concat(parts);
  for (let times = roll(6); times > 0; times--) {
    const now = all(), at = roll(now.length + 1), count = roll(500), kind = roll(4);
    if (kind === 0) parts = [now.subarray(0, at), bytes(count, 256, roll), now.subarray(at)];
    else if (kind === 1) parts = [now.subarray(0, at), now.subarray(Math.min(at + count, now.length))];
    else if (kind === 2) parts = [now.subarray(at), now.subarray(0, at)];
    else { const copy = Uint8Array.from(now); for (let one = roll(16); one < copy.length; one += 16 + roll(40)) copy[one] = (copy[one] ?? 0) + 3; parts = [copy]; }
  }
  return Uint8Array.from(all());
}
const deflate = (from: Uint8Array): Uint8Array => deflateRawSync(from, { level: 9 });
const oldOf = (from: Uint8Array): Old => ({
  size: from.length,
  read: (at, into) => {
    if (at < 0 || at + into.length > from.length) throw new Error("read outside");
    into.set(from.subarray(at, at + into.length));
  },
});
function applied(delta: Uint8Array, old: Uint8Array, size: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let length = 0;
  applyDelta(delta, oldOf(old), size, (part) => { length += part.length; expect(length).toBeLessThanOrEqual(size); parts.push(Uint8Array.from(part)); });
  return Uint8Array.from(Buffer.concat(parts));
}

test("inflate reads what zlib writes, in every kind of block", () => {
  const roll = dice(1);
  for (let round = 0; round < 120; round++) {
    const text = bytes(roll(round % 10 === 0 ? 90000 : 3000), [2, 20, 256][round % 3] ?? 2, roll);
    for (const options of [{ level: 0 }, { level: 9 }, { level: 9, strategy: 4 }, { level: 1, strategy: 2 }]) {
      const packed = deflateRawSync(text, options), from = new Inflate(packed, 0, packed.length), read = new Uint8Array(text.length);
      for (let at = 0; at < read.length; at++) read[at] = from.next();
      expect(Buffer.compare(read, text)).toBe(0);
      expect(() => from.next()).toThrow("ended before");
    }
  }
});

describe("a difference", () => {
  test("gives back the same bytes, whatever changed", () => {
    const roll = dice(2);
    for (let round = 0; round < 400; round++) {
      const old = bytes(roll(round % 20 === 0 ? 200000 : 6000), [3, 60, 256][round % 3] ?? 3, roll), now = round % 7 === 0 ? bytes(roll(3000), 256, roll) : changed(old, roll);
      expect(Buffer.compare(applied(makeDelta(old, now, deflate), old, now.length), now)).toBe(0);
    }
  });
  test("costs what changed, not the size of the file", () => {
    const old = bytes(500_000, 256, dice(3)), now = Uint8Array.from(old);
    now[250_000] = (now[250_000] ?? 0) + 1;
    expect(makeDelta(old, now, deflate).length).toBeLessThan(100);
    const moved = Buffer.concat([Buffer.from("a new start"), old]);
    expect(makeDelta(old, moved, deflate).length).toBeLessThan(120);
  });
  test("broken in any byte, or cut: it stops or gives another file, and never writes too much nor reads outside", () => {
    const roll = dice(4), old = bytes(4000, 60, roll), now = changed(changed(old, roll), roll), delta = makeDelta(old, now, deflate);
    let stopped = 0;
    for (let at = 0; at < delta.length; at++) {
      for (const flip of [1, 128, 255]) {
        const wrong = Uint8Array.from(delta);
        wrong[at] = (wrong[at] ?? 0) ^ flip;
        try { applied(wrong, old, now.length); } catch (error) { expect(String(error)).not.toContain("read outside"); stopped++; }
      }
    }
    for (let cut = 0; cut < delta.length; cut += 7) expect(() => applied(delta.subarray(0, cut), old, now.length)).toThrow();
    expect(stopped).toBeGreaterThan(20);
  });
  test("made for another old file, it does not give the new one", () => {
    const roll = dice(5), old = bytes(3000, 256, roll), now = changed(old, roll), other = Uint8Array.from(old).reverse();
    let same = false;
    try { same = Buffer.compare(applied(makeDelta(old, now, deflate), other, now.length), now) === 0; } catch { /* it stopped */ }
    expect(same).toBe(false);
  });
});
