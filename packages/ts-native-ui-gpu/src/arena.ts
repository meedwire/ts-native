// Raw memory for staging uploads, from anonymous mmap and never from malloc: bionic tags heap pointers on
// Android (KNOWN_ISSUES §71) and a tagged address does not fit a native:mem handle. This is the Linux
// flavour (MAP_PRIVATE | MAP_ANONYMOUS = 0x22); arena.macos.ts has the Darwin flag value.
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";

const arenaLibc = foreign.lib("c");
const arenaMmap = arenaLibc.fn<(addr: ptr, len: usize, prot: i32, flags: i32, fd: i32, off: usize) => ptr>("mmap");

// `size` zeroed bytes, page aligned. Release with the same size.
export function arenaAllocate(size: number): ptr {
  return arenaMmap(0, size, 3, 0x22, -1, 0);
}
