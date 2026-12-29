// The thread that decodes a picture. It makes no value: it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readyState } from "@meedwire/ts-native-ui-engine/box-tree/solid";

"use raw";

const threadSystem = foreign.lib("c");
const threadOnMain = threadSystem.fn<(queue: usize, given: usize, run: ptr) => void>("dispatch_async_f");
const threadFree = threadSystem.fn<(at: usize) => void>("free");
const threadLeave = threadSystem.fn<(object: usize) => void>("CFRelease");
const threadWhole = threadSystem.fn<(source: usize, at: usize, options: usize) => usize>("CGImageSourceCreateThumbnailAtIndex");
const threadWidth = threadSystem.fn<(picture: usize) => usize>("CGImageGetWidth");
const threadHeight = threadSystem.fn<(picture: usize) => usize>("CGImageGetHeight");
const threadTexels = threadSystem.fn<(into: usize, format: usize, behind: usize, picture: usize, flags: u32) => isize>("vImageBuffer_InitWithCGImage");

// The job of the page: what became of it (0 = not yet, -1 = the texels will not be there, the rest in `solid.ts`), how many texels it has across and down,
// where they go and how many bytes are there.
export const PAGE_STATE = 0, PAGE_WIDTH = 4, PAGE_HEIGHT = 8, PAGE_TEXELS = 16, PAGE_ROOM = 24, PAGE_BYTES = 32;
// What the thread is given: the job of the page, the file, how it is decoded, the queue of the main thread, what tells the page there, and what
// became of it. After it, a `vImage_Buffer` (where, height, width, bytes of a row) and a `vImage_CGImageFormat` (bits, colors, order).
export const READ_JOB = 0, READ_FILE = 8, READ_HOW = 16, READ_QUEUE = 24, READ_TOLD = 32, READ_STATE = 40, READ_INTO = 48, READ_FORMAT = 80, READ_COLORS = 88, READ_BYTES = 120;
const INTO_ROW = 24, BITS_OF_ONE = 0, BITS_OF_ALL = 4, ORDER = 16;
// The alpha is the last of four bytes, and the colors are not multiplied by it. The texels go where the page has room for them.
const RGBA = 0x4003, NO_ALLOCATE = 512;

export function ntuiReadPictureThread(read: usize): usize {
  const job = mem.readUsize(read, READ_JOB), file = mem.readUsize(read, READ_FILE), how = mem.readUsize(read, READ_HOW), into = read + READ_INTO, format = read + READ_FORMAT;
  const picture = threadWhole(file, 0, how);
  let state = -1;
  if (picture !== 0) {
    const width = threadWidth(picture), height = threadHeight(picture);
    if (width * height * 4 <= mem.readUsize(job, PAGE_ROOM)) {
      mem.writeI32(job, PAGE_WIDTH, width);
      mem.writeI32(job, PAGE_HEIGHT, height);
      mem.writeUsize(into, 0, mem.readUsize(job, PAGE_TEXELS));
      mem.writeUsize(into, INTO_ROW, width * 4);
      mem.writeI32(format, BITS_OF_ONE, 8);
      mem.writeI32(format, BITS_OF_ALL, 32);
      mem.writeI32(format, ORDER, RGBA);
      if (threadTexels(into, format, 0, picture, NO_ALLOCATE) === 0) state = readyState(mem.readUsize(job, PAGE_TEXELS), width * height * 4);
    }
    threadLeave(picture);
  }
  threadLeave(how);
  threadLeave(file);
  mem.writeI32(read, READ_STATE, state);
  threadOnMain(mem.readUsize(read, READ_QUEUE), read, mem.readUsize(read, READ_TOLD));
  return 0;
}
/** On the main thread, where the page looks at the state. */
export function ntuiPictureRead(read: usize): void {
  mem.writeI32(mem.readUsize(read, READ_JOB), PAGE_STATE, mem.readI32(read, READ_STATE));
  threadFree(read);
}
abi.c(ntuiReadPictureThread);
abi.c(ntuiPictureRead);
