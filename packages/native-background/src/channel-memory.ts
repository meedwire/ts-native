// Memory of the system for what goes in and out of it. A `Uint8Array` would put 220 KB in a program that has none.
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";

const system = foreign.lib("c");
const memory = system.fn<(count: usize, bytes: usize) => ptr>("calloc"), release = system.fn<(at: ptr) => void>("free");

/** Memory with zeros in it, until `free`. */
export function take(bytes: number): number {
  const at = mem.addr(memory(1, bytes));
  if (at === 0) throw new Error("native-background: no memory for " + bytes + " bytes");
  return at;
}
export function free(at: number): void { release(at); }
export function withMemory<T>(bytes: number, run: (at: number) => T): T {
  const at = take(bytes);
  try { return run(at); } finally { release(at); }
}
