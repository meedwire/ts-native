// Windows: a large region takes its pages as they are written (`memory-fault.windows.ts`), a small one at once. See memory.ts.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { ntuiFaultRange, ntuiPageFault } from "./memory-fault.windows.ts";

const boxTreeKernel = foreign.lib("kernel32");
const boxTreePages = boxTreeKernel.fn<(address: usize, size: usize, type: u32, protect: u32) => usize>("VirtualAlloc");
const boxTreeFree = boxTreeKernel.fn<(address: usize, size: usize, type: u32) => i32>("VirtualFree");
const boxTreeOnFault = boxTreeKernel.fn<(first: u32, handler: ptr) => ptr>("AddVectoredExceptionHandler");
const boxTreeRange = foreign.indirect<(from: usize, to: usize) => i32>();

const LARGE = 1 << 18, GRAIN = 1 << 16, ADDRESSES = 2 ** 35;
let addressFrom = 0, addressNext = 0, addressEnd = 0;

function takeAddresses(): void {
  addressEnd = -1;
  const from = boxTreePages(0, ADDRESSES, 0x2000, 4);
  if (from === 0) return;
  boxTreeRange(foreign.addressOf(ntuiFaultRange), from, from + ADDRESSES);
  boxTreeOnFault(1, foreign.addressOf(ntuiPageFault));
  addressFrom = from;
  addressNext = from;
  addressEnd = from + ADDRESSES;
}
export function reserveRegion(bytes: number): number {
  if (addressEnd === 0) takeAddresses();
  if (bytes < LARGE || addressNext + bytes > addressEnd) return boxTreePages(0, bytes, 0x3000, 4);
  const address = addressNext;
  addressNext += Math.ceil(bytes / GRAIN) * GRAIN;
  return address;
}
// Gives the pages back to the system: what they hold is lost, the addresses stay.
export function forgetRegion(address: number, bytes: number): void {
  if (address >= addressFrom && address < addressEnd) boxTreeFree(address, bytes, 0x4000);
  else boxTreePages(address, bytes, 0x80000, 4);
}
