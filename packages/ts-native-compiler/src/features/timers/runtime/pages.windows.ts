// Windows flavour of pages.ts: VirtualAlloc/VirtualFree (kernel32, always linked), no mmap.
// MEM_COMMIT | MEM_RESERVE = 0x3000, PAGE_READWRITE = 4, MEM_RELEASE = 0x8000. Fresh pages are zeroed.
import { foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

// Machine words, like the kernel that calls it.
"use raw";

const timerPagesLib = foreign.lib("c");
const timerVirtualAlloc = timerPagesLib.fn<(addr: ptr<"void">, size: usize, type: u32, protect: u32) => ptr<"void">>("VirtualAlloc");
const timerVirtualFree = timerPagesLib.fn<(addr: ptr<"void">, size: usize, type: u32) => u32>("VirtualFree");

export function timerPageAlloc(size: number): number {
  return mem.addr(timerVirtualAlloc(0, size, 0x3000, 4));
}

// MEM_RELEASE frees the whole reservation and requires size 0.
export function timerPageFree(address: number, _bytes: number): void {
  timerVirtualFree(address, 0, 0x8000);
}
