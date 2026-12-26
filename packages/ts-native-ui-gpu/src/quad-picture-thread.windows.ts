// What decodes a picture on Windows. It runs on a thread of its own, so it makes no value: it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const threadOle = foreign.lib("ole32");
const threadComEnter = threadOle.fn<(reserved: ptr, flags: u32) => i32>("CoInitializeEx");
const threadComLeave = threadOle.fn<() => void>("CoUninitialize");
const threadConvert = foreign.lib("windowscodecs").fn<(format: ptr, source: ptr, out: ptr) => i32>("WICConvertBitmapSource");
const threadCom = foreign.table("vtable", { receiver: 0 });
const threadRelease = threadCom.fn<(self: ptr) => u32>(2);
const threadCopy = threadCom.fn<(self: ptr, rect: ptr, stride: u32, bytes: u32, pixels: ptr) => i32>(7);

// The job: what became of it (0 = not yet, 1 = the texels are there, -1 = they will not be), the size, the frame of the file, the
// texels, the format they are asked in, and room for an answer.
export const WIN_JOB = 80, WIN_JOB_STATE = 0, WIN_JOB_WIDTH = 4, WIN_JOB_HEIGHT = 8, WIN_JOB_FRAME = 16, WIN_JOB_TEXELS = 24, WIN_JOB_FORMAT = 32, WIN_JOB_OUT = 48;

export function ntuiDecodePicture(job: usize): usize {
  const entered = threadComEnter(0, 0), frame = mem.readUsize(job, WIN_JOB_FRAME), out = job + WIN_JOB_OUT;
  const stride = mem.readU32(job, WIN_JOB_WIDTH) * 4;
  let state = -1;
  if (threadConvert(job + WIN_JOB_FORMAT, frame, out) >= 0) {
    const source = mem.readUsize(out, 0);
    if (threadCopy(source, 0, stride, stride * mem.readU32(job, WIN_JOB_HEIGHT), mem.readUsize(job, WIN_JOB_TEXELS)) >= 0) state = 1;
    threadRelease(source);
  }
  threadRelease(frame);
  if (entered >= 0) threadComLeave();
  mem.writeI32(job, WIN_JOB_STATE, state);
  return 0;
}
abi.c(ntuiDecodePicture);
