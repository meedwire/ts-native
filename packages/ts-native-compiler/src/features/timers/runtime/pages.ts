// Anonymous zero-filled pages for the timer kernel, from mmap — NOT calloc/realloc/free: bionic
// (Android) malloc-family pointers carry a top-byte TBI tag (0xB4...) that cannot round-trip the
// kernel's 61-bit tagged-int lane (lsl#3/asr#3 morphs the tag), which corrupts every pointer stored
// in the CB and faults on the timer thread. mmap pages are untagged plain addresses < 2^48 on both
// platforms, the same reasoning as the GC kernel's page shims (which only exist in shared
// self-hosted-GC images, so this kernel calls mmap directly). `pages.windows.ts` is the Windows
// flavour (VirtualAlloc); the resolver picks it by platform suffix.
//
// Top-level names are unique on purpose: the compiler's top-level scope is flat across modules.
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";

// Machine words, like the kernel that calls it (and no handle allocated for the pointer that mmap returns).
"use raw";

const timerPagesLib = foreign.lib("c");
const timerMmap = timerPagesLib.fn<
  (addr: ptr<"void">, len: usize, prot: i32, flags: i32, fd: i32, off: usize) => ptr<"void">
>("mmap");
const timerMunmap = timerPagesLib.fn<(addr: ptr<"void">, len: usize) => i32>("munmap");

// MAP_PRIVATE|MAP_ANONYMOUS differs per platform (linux/android 0x22, darwin 0x1002). Probed once at
// first allocation: try the linux value, fall back to the darwin value on MAP_FAILED.
let timerMapAnonFlags: number = 0;

export function timerPageAlloc(size: number): number {
  const MAP_FAILED = -1;
  if (timerMapAnonFlags !== 0) {
    const p = mem.addr(timerMmap(0, size, 3, timerMapAnonFlags, -1, 0));
    return p === MAP_FAILED ? 0 : p;
  }
  const linuxFlags = 34; // MAP_PRIVATE(2) | MAP_ANONYMOUS(0x20)
  const darwinFlags = 4098; // MAP_PRIVATE(2) | MAP_ANON(0x1000)
  let p = mem.addr(timerMmap(0, size, 3, linuxFlags, -1, 0));
  if (p !== MAP_FAILED && p !== 0) {
    timerMapAnonFlags = linuxFlags;
    return p;
  }
  p = mem.addr(timerMmap(0, size, 3, darwinFlags, -1, 0));
  if (p !== MAP_FAILED && p !== 0) {
    timerMapAnonFlags = darwinFlags;
    return p;
  }
  return 0;
}

export function timerPageFree(address: number, bytes: number): void {
  timerMunmap(address, bytes);
}
