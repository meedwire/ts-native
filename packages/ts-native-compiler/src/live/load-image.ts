// Part of a program that takes changes while it runs on macOS, or in the simulator of iOS: puts in memory what `image.ts` linked. It is compiled with the program,
// and no other build has it.
//
// The code is written before its pages can run, and cannot be written after: the system gives no page that does both.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";

const imageC = foreign.lib("c");
const imageRoom = imageC.fn<(at: usize, bytes: usize, may: i32, how: i32, file: i32, from: usize) => ptr>("mmap");
const imageMay = imageC.fn<(at: usize, bytes: usize, may: i32) => i32>("mprotect");
const imageFresh = imageC.fn<(at: usize, bytes: usize) => void>("sys_icache_invalidate");
const imageFind = imageC.fn<(where: isize, name: ptr) => ptr>("dlsym");
const imageText = imageC.fn<(at: usize, end: utf8) => string>("strcat");
const READ_WRITE = 3, READ_RUN = 5, OWN_MEMORY = 0x1002, ANYWHERE = -2, MAGIC = 0x494c544e, VERSION = 1, HEADER = 40;
// What the images of before brought: the system does not know their names.
const imageNames = new Map<string, number>();

function imageAddress(name: number): number {
  const own = imageNames.get(imageText(name, ""));
  return own ?? imageFind(ANYWHERE, name);
}

// `at`: the bytes of an image. Returns why it was not loaded, or "". Until all of it is found nothing of the program changes.
export function loadImage(at: number, bytes: number): string {
  if (bytes < HEADER || mem.readU32(at) !== MAGIC || mem.readU32(at, 4) !== VERSION) return "this is not code for this program";
  const code = mem.readU32(at, 8), whole = mem.readU32(at, 12), comes = mem.readU32(at, 16), own = mem.readU32(at, 20), outside = mem.readU32(at, 24), doors = mem.readU32(at, 28), seen = mem.readU32(at, 32);
  const outsideAt = at + HEADER + own * 8, doorsAt = outsideAt + outside * 12, seenAt = doorsAt + doors * 8, names = seenAt + seen * 8;
  const block = imageRoom(0, whole, READ_WRITE, OWN_MEMORY, -1, 0);
  // What `mmap` gives when there is none is -1.
  if (block <= 0) return "the system gave no memory for the code";
  mem.copy(block, at + bytes - comes, comes);
  for (let i = 0; i < own; i += 1) mem.writePtr(block, mem.readU32(at, HEADER + i * 8), block + mem.readU32(at, HEADER + i * 8 + 4));
  for (let i = 0; i < outside; i += 1) {
    const name = names + mem.readU32(outsideAt, i * 12 + 4), found = imageAddress(name);
    if (found === 0) return "the program does not have " + imageText(name, "");
    mem.writePtr(block, mem.readU32(outsideAt, i * 12), found + mem.readU32(outsideAt, i * 12 + 8));
  }
  for (let i = 0; i < doors; i += 1) {
    const name = names + mem.readU32(doorsAt, i * 8);
    if (imageAddress(name) === 0) return "the program does not have " + imageText(name, "");
  }
  if (imageMay(block, code, READ_RUN) !== 0) return "the system does not let the memory of the code run";
  imageFresh(block, code);
  for (let i = 0; i < seen; i += 1) imageNames.set(imageText(names + mem.readU32(seenAt, i * 8), ""), block + mem.readU32(seenAt, i * 8 + 4));
  for (let i = 0; i < doors; i += 1) mem.writePtr(imageAddress(names + mem.readU32(doorsAt, i * 8)), 0, block + mem.readU32(doorsAt, i * 8 + 4));
  return "";
}
