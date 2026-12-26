// Windows flavour of arena.ts: VirtualAlloc/VirtualFree from kernel32 (always linked), no mmap.
// MEM_COMMIT | MEM_RESERVE = 0x3000, PAGE_READWRITE = 4, MEM_RELEASE = 0x8000. Fresh pages are zeroed.
import { foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";

const arenaKernel = foreign.lib("c");
const arenaVirtualAlloc = arenaKernel.fn<(addr: ptr, size: usize, type: u32, protect: u32) => ptr>("VirtualAlloc");

export function arenaAllocate(size: number): ptr {
  return arenaVirtualAlloc(0, size, 0x3000, 4);
}
