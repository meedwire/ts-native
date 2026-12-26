// Darwin flavour of arena.ts: MAP_PRIVATE | MAP_ANON = 0x1002.
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";

const arenaLibc = foreign.lib("c");
const arenaMmap = arenaLibc.fn<(addr: ptr, len: usize, prot: i32, flags: i32, fd: i32, off: usize) => ptr>("mmap");

export function arenaAllocate(size: number): ptr {
  return arenaMmap(0, size, 3, 0x1002, -1, 0);
}
