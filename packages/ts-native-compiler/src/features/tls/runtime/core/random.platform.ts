/** Unsupported target; the module resolver selects a supported OS adapter. */
import type { ptr } from "native:ffi";

export function writeKernelRandom(address: ptr, length: number): void {
  throw new Error("TLS_RANDOM_PLATFORM_UNSUPPORTED");
}
