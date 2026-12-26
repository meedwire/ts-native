/** Kernel entropy via the OS ABI; protocol and cryptography remain TypeScript. */
import { mem } from "native:mem";
import { Bytes, MAX_BYTES } from "./bytes";
import { writeKernelRandom } from "./random.platform";

const ENTROPY_BLOCK_BYTES = 256;

/** Replaces storage's contents. The caller retains ownership, including on error. */
export function fillRandom(storage: Bytes, length: number): void {
  if (length < 0 || length > MAX_BYTES || length % 1 !== 0) throw new Error("TLS_RANDOM_LENGTH");
  storage.reserve(length);
  storage.length = 0;
  try {
    for (let offset = 0; offset < length; offset += ENTROPY_BLOCK_BYTES) {
      const remaining = length - offset;
      const count = remaining < ENTROPY_BLOCK_BYTES ? remaining : ENTROPY_BLOCK_BYTES;
      writeKernelRandom(mem.addr(storage.data) + offset, count);
    }
    storage.length = length;
  } catch (error) {
    mem.fill(storage.data, 0, length);
    throw error;
  }
}

/** Returns owned entropy bytes; no deterministic fallback is permitted. */
export function randomBytes(length: number): Bytes {
  if (length < 0 || length > MAX_BYTES || length % 1 !== 0) throw new Error("TLS_RANDOM_LENGTH");
  const storage = new Bytes(length === 0 ? 1 : length);
  try {
    fillRandom(storage, length);
    return storage;
  } catch (error) {
    storage.close();
    throw error;
  }
}
