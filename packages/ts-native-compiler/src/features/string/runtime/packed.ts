/**
 * The reader of the tables that scripts/generate/gen-unicode-tables.ts writes: numbers in base 91, in a text that stays in the read-only part
 * of the program. What is looked up often is laid out once in a room of the heap, the first time a text needs it.
 *
 * This file and the ones that end in `-raw.ts` run on machine words: whole numbers, compared without a sign, and addresses. The code of a table is
 * several times smaller that way, and does the same work in every processor and at every level of optimization.
 */
import { mem } from "native:mem";

"use raw";

let packedAt = 0;

/** Starts to read at `address`. */
export function packedOpen(address: number): void {
  packedAt = address;
}

function packedDigit(): number {
  const letter = mem.readU8(packedAt, 0);
  packedAt = packedAt + 1;
  return letter > 92 ? letter - 36 : letter - 35;
}

export function packedNext(): number {
  const first = packedDigit();
  if (first < 60) return first;
  if (first < 85) return 60 + (first - 60) * 91 + packedDigit();
  let value = first < 90 ? first - 85 : packedDigit();
  value = value * 91 + packedDigit();
  return value * 91 + packedDigit();
}

/** `near` with a difference added, which can be negative. */
export function packedNear(near: number): number {
  const value = packedNext();
  return value % 2 === 1 ? near - (value + 1) / 2 : near + value / 2;
}
