/**
 * Android reads /dev/urandom: getentropy/getrandom only exist in bionic from API
 * level 28, and the hosts support API 24.
 */
import { foreign, type i32, type isize, type ptr, type usize, type utf8 } from "native:ffi";
import { mem } from "native:mem";

const randomSystem = foreign.lib("c");
const openDevice = randomSystem.fn<(path: utf8, flags: i32) => i32>("open");
const readDevice = randomSystem.fn<(fd: i32, buffer: ptr, length: usize) => isize>("read");
const closeDevice = randomSystem.fn<(fd: i32) => i32>("close");
const errnoLocation = randomSystem.fn<() => ptr>("__errno");
const READ_ONLY_CLOSE_ON_EXEC = 0x80000;
const INTERRUPTED = 4;

export function writeKernelRandom(address: ptr, length: number): void {
  const fd = openDevice("/dev/urandom", READ_ONLY_CLOSE_ON_EXEC);
  if (fd < 0) throw new Error("TLS_RANDOM_UNAVAILABLE");
  try {
    let filled = 0;
    while (filled < length) {
      const read = readDevice(fd, mem.addr(address) + filled, length - filled);
      if (read > 0) filled = filled + read;
      else if (read < 0 && mem.readI32(errnoLocation(), 0) === INTERRUPTED) continue;
      else throw new Error("TLS_RANDOM_UNAVAILABLE");
    }
  } finally { closeDevice(fd); }
}
