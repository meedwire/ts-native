/** Windows: the generator the system prefers, which bcrypt.dll gives without a handle. */
import { foreign, type i32, type ptr, type u32, type usize } from "native:ffi";

const randomSystem = foreign.lib("bcrypt");
const genRandom = randomSystem.fn<(algorithm: usize, buffer: ptr, length: u32, flags: u32) => i32>("BCryptGenRandom");
const USE_SYSTEM_PREFERRED_RNG = 2;

export function writeKernelRandom(address: ptr, length: number): void {
  if (genRandom(0, address, length, USE_SYSTEM_PREFERRED_RNG) < 0) throw new Error("TLS_RANDOM_UNAVAILABLE");
}
