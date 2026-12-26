// Windows counts a page as used by the program when it is asked for, not when something is written in it, and the tables ask for room they
// may never use. So they only take addresses, and the first write in a page, which faults, brings it. Runs inside the fault: no value here.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const faultCommit = foreign.lib("kernel32").fn<(address: usize, size: usize, type: u32, protect: u32) => usize>("VirtualAlloc");
const FAULT_PAGES = 65536;
let faultFrom = 0, faultTo = 0;

export function ntuiFaultRange(from: usize, to: usize): i32 {
  faultFrom = from;
  faultTo = to;
  return 0;
}
abi.c(ntuiFaultRange);

// INFO is an EXCEPTION_POINTERS: the record of the fault says, at 40, the address that was touched. -1 = try again, 0 = not ours.
export function ntuiPageFault(info: ptr): i32 {
  const record = mem.readUsize(info, 0), at = mem.readUsize(record, 40);
  if (mem.readU32(record, 0) !== 0xc0000005 || at < faultFrom || at >= faultTo) return 0;
  return faultCommit(at - at % FAULT_PAGES, FAULT_PAGES, 0x1000, 4) === 0 ? 0 : -1;
}
abi.c(ntuiPageFault);
