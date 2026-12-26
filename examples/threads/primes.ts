import { parallel } from "native:threads";

const BLOCK = 10000, BLOCKS = Array.from({ length: 400 }, (_, block) => block);
export const LAST = BLOCK * BLOCKS.length;

function isPrime(n: number): boolean {
  if (n < 4) return n > 1;
  if (n % 2 === 0) return false;
  for (let d = 3; d * d <= n; d += 2) if (n % d === 0) return false;
  return true;
}
function primesOf(block: number): number {
  let found = 0;
  for (let n = block * BLOCK; n < (block + 1) * BLOCK; n++) if (isPrime(n)) found++;
  return found;
}

/** The primes below LAST, counted by at most `threads` cores while the screen goes on. */
export async function countPrimes(threads: number, signal: AbortSignal): Promise<number> {
  const found = await parallel(BLOCKS, primesOf, { threads, signal });
  return found.reduce((sum, one) => sum + one, 0);
}
