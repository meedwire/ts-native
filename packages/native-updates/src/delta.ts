// Makes a file of another and of what changed. The device runs this, on bytes that nobody checked yet: it never reads outside the old file nor writes more than
// the size that was signed, and the SHA-256 of what came out has the last word.
//
// A difference is `TSND`, the version of the format, the sizes of its three parts as 32 bits, and the parts, each compressed apart:
//   steps    for each piece: how many bytes are the old ones corrected, how many are new, and how far the place in the old file jumps after them
//   changes  the corrections: how many bytes in a row are equal, how many are not, and what to add to each of these
//   fresh    the new bytes
// A program built again is mostly the same bytes with other addresses inside: that is why a piece is corrected, and not only copied.
import { Inflate } from "./inflate.ts";

export const MAGIC: readonly number[] = [84, 83, 78, 68, 1];
export const HEADER = 17;

/** The old file. Only what is asked for is in memory. */
export interface Old {
  readonly size: number;
  /** Fills `into` with the bytes from `at`. */
  read(at: number, into: Uint8Array): void;
}

const CHUNK = 65536;

function wordAt(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) + (bytes[at + 1] ?? 0) * 256 + (bytes[at + 2] ?? 0) * 65536 + (bytes[at + 3] ?? 0) * 16777216;
}

function numberOf(from: Inflate): number {
  let value = 0, unit = 1;
  for (;;) {
    const byte = from.next();
    value += (byte & 127) * unit;
    if (byte < 128) return value;
    unit *= 128;
    if (unit > 2 ** 42) throw new Error("the difference has a number that is too big");
  }
}

/** Gives the new file to `write`, in order, in pieces that are only good until it returns. */
export function applyDelta(delta: Uint8Array, old: Old, size: number, write: (bytes: Uint8Array) => void): void {
  for (let at = 0; at < MAGIC.length; at++) if (delta[at] !== MAGIC[at]) throw new Error("this is not a difference that this version knows");
  const a = HEADER, b = a + wordAt(delta, MAGIC.length), c = b + wordAt(delta, MAGIC.length + 4), end = c + wordAt(delta, MAGIC.length + 8);
  if (end !== delta.length) throw new Error("the difference is not whole");
  const steps = new Inflate(delta, a, b), changes = new Inflate(delta, b, c), fresh = new Inflate(delta, c, end);
  const chunk = new Uint8Array(CHUNK);
  let made = 0, place = 0, equal = 0, other = 0;
  while (made < size) {
    const corrected = numberOf(steps), added = numberOf(steps), jump = numberOf(steps);
    // A piece may be only a jump; the steps end, and with them the loop.
    if (made + corrected + added > size) throw new Error("the difference makes a file of another size");
    if (place < 0 || place + corrected > old.size) throw new Error("the difference reads outside the old file");
    for (let left = corrected; left > 0;) {
      const piece = chunk.subarray(0, Math.min(left, CHUNK));
      old.read(place, piece);
      for (let at = 0; at < piece.length;) {
        if (equal === 0 && other === 0) {
          equal = numberOf(changes);
          other = numberOf(changes);
          if (equal + other === 0) throw new Error("the difference has a correction of nothing");
        }
        if (equal > 0) {
          const run = Math.min(equal, piece.length - at);
          equal -= run;
          at += run;
        } else {
          piece[at] = (piece[at] ?? 0) + changes.next();
          other--;
          at++;
        }
      }
      write(piece);
      place += piece.length;
      left -= piece.length;
    }
    for (let left = added; left > 0;) {
      const piece = chunk.subarray(0, Math.min(left, CHUNK));
      for (let at = 0; at < piece.length; at++) piece[at] = fresh.next();
      write(piece);
      left -= piece.length;
    }
    made += corrected + added;
    place += jump % 2 === 0 ? jump / 2 : -(jump + 1) / 2;
  }
}
