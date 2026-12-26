// Zeroed regions of raw memory for the box tree, from anonymous mmap (bionic tags malloc pointers). A region is a
// reservation: pages it never touches cost nothing, so every table has a fixed address and never grows by copying.
// This is the Linux flag value (MAP_PRIVATE | MAP_ANONYMOUS); memory.macos.ts has the Darwin one.
import { foreign } from "native:ffi";
import type { i32, usize } from "native:ffi";

const boxTreeMap = foreign.lib("c").fn<(address: usize, length: usize, protection: i32, flags: i32, file: i32, offset: usize) => usize>("mmap");

export function reserveRegion(bytes: number): number {
  return boxTreeMap(0, bytes, 3, 0x22, -1, 0);
}
const boxTreeAdvise = foreign.lib("c").fn<(address: usize, length: usize, advice: i32) => i32>("madvise");
// Gives the pages back to the system: what they hold is lost, the addresses stay.
export function forgetRegion(address: number, bytes: number): void { boxTreeAdvise(address, bytes, 4); }
