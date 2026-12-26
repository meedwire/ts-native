/** Shared getentropy ABI used by the Darwin and Linux platform adapters. */
import { foreign, type i32, type ptr, type usize } from "native:ffi";

const entropySystem = foreign.lib("c");
const getEntropy = entropySystem.fn<(buffer: ptr, length: usize) => i32>("getentropy");

export function writeKernelRandom(address: ptr, length: number): void {
  if (getEntropy(address, length) !== 0) throw new Error("TLS_RANDOM_UNAVAILABLE");
}
