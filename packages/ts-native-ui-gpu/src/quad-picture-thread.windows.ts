// What opens and decodes a picture on Windows. It runs on threads of their own, so it makes no value: it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readyState } from "@meedwire/ts-native-ui-engine/box-tree/solid";

"use raw";

const threadOle = foreign.lib("ole32");
const threadComEnter = threadOle.fn<(reserved: ptr, flags: u32) => i32>("CoInitializeEx");
const threadComLeave = threadOle.fn<() => void>("CoUninitialize");
const threadOleCreate = threadOle.fn<(what: ptr, outer: ptr, context: u32, as: ptr, out: ptr) => i32>("CoCreateInstance");
// It keeps a copy of the bytes.
const threadStream = foreign.lib("shlwapi").fn<(bytes: ptr, length: u32) => ptr>("SHCreateMemStream");
const threadConvert = foreign.lib("windowscodecs").fn<(format: ptr, source: ptr, out: ptr) => i32>("WICConvertBitmapSource");
const threadCom = foreign.table("vtable", { receiver: 0 });
const threadRelease = threadCom.fn<(self: ptr) => u32>(2);
const threadOpenPath = threadCom.fn<(factory: ptr, path: ptr, vendor: ptr, access: u32, options: u32, out: ptr) => i32>(3);
const threadOpenStream = threadCom.fn<(factory: ptr, stream: ptr, vendor: ptr, options: u32, out: ptr) => i32>(4);
const threadFrame = threadCom.fn<(decoder: ptr, index: u32, out: ptr) => i32>(13);
const threadSize = threadCom.fn<(frame: ptr, width: ptr, height: ptr) => i32>(3);
const threadAbout = threadCom.fn<(frame: ptr, out: ptr) => i32>(8);
const threadTold = threadCom.fn<(about: ptr, name: ptr, out: ptr) => i32>(5);
const threadFormat = threadCom.fn<(source: ptr, out: ptr) => i32>(4);
const threadCopy = threadCom.fn<(self: ptr, rect: ptr, stride: u32, bytes: u32, pixels: ptr) => i32>(7);
const threadScaler = threadCom.fn<(factory: ptr, out: ptr) => i32>(11);
const threadScale = threadCom.fn<(scaler: ptr, source: ptr, width: u32, height: u32, how: u32) => i32>(8);
const threadTurner = threadCom.fn<(factory: ptr, out: ptr) => i32>(13);
const threadTurn = threadCom.fn<(turner: ptr, source: ptr, how: u32) => i32>(8);
const threadHold = threadCom.fn<(factory: ptr, source: ptr, when: u32, out: ptr) => i32>(18);

// The job: what became of it (0 = not yet, 1 = the texels are there, -1 = they will not be, 2 = the file is open), the size the texels have (that
// of the frame until it is known), how the frame has to be turned (0 = it does not), the frame of the file, the texels, the factory, and the
// size to bring the frame to before it is turned (0 = its own). Then three formats (the one asked, the one with the colors multiplied by the
// alpha, and the one of a photo) and room for an answer. To open it: the bytes, how many (0 = it is the path of a file), the names of
// `WIN_NAMES`, and how the file says that it lies, from 1 to 8.
export const WIN_JOB = 160, WIN_JOB_STATE = 0, WIN_JOB_WIDTH = 4, WIN_JOB_HEIGHT = 8, WIN_JOB_TURN = 12, WIN_JOB_FRAME = 16, WIN_JOB_TEXELS = 24, WIN_JOB_FACTORY = 32,
  WIN_JOB_ACROSS = 40, WIN_JOB_DOWN = 44, WIN_JOB_FORMAT = 48, WIN_JOB_SOFT = 64, WIN_JOB_PHOTO = 80, WIN_JOB_OUT = 96, WIN_JOB_BYTES = 120, WIN_JOB_NAMES = 128,
  WIN_JOB_LENGTH = 136, WIN_JOB_LIES = 140;
// The names of the factory (its class, and what is asked of it) and of the orientation in what a file says of itself.
export const WIN_NAMES = 128, WIN_NAMES_FACTORY = 0, WIN_NAMES_AS = 16, WIN_NAMES_LIES = 32;
const OPEN_READ = 0x80000000, VT_UI2 = 18;
// WICBitmapInterpolationModeFant, WICBitmapCacheOnLoad
const FANT = 3, ON_LOAD = 2;

// How the frame says that it lies.
function ntuiPictureLies(job: usize, frame: usize): i32 {
  const out = job + WIN_JOB_OUT;
  if (threadAbout(frame, out) < 0) return 1;
  const about = mem.readUsize(out, 0);
  mem.writeUsize(out, 0, 0);
  const told = threadTold(about, mem.readUsize(job, WIN_JOB_NAMES) + WIN_NAMES_LIES, out) >= 0 && mem.readU16(out, 0) === VT_UI2 ? mem.readU16(out, 8) : 1;
  threadRelease(about);
  return told >= 1 && told <= 8 ? told : 1;
}
// 2 when the file is open, and -1 when it cannot be.
function ntuiPictureOpened(job: usize): i32 {
  const out = job + WIN_JOB_OUT, names = mem.readUsize(job, WIN_JOB_NAMES), bytes = mem.readUsize(job, WIN_JOB_BYTES), length = mem.readU32(job, WIN_JOB_LENGTH);
  if (mem.readUsize(job, WIN_JOB_FACTORY) === 0) {
    if (threadOleCreate(names + WIN_NAMES_FACTORY, 0, 1, names + WIN_NAMES_AS, out) < 0) return -1;
    mem.writeUsize(job, WIN_JOB_FACTORY, mem.readUsize(out, 0));
  }
  const factory = mem.readUsize(job, WIN_JOB_FACTORY);
  let opened: i32 = -1;
  if (length === 0) opened = threadOpenPath(factory, bytes, 0, OPEN_READ, 0, out);
  else {
    const stream = mem.addr(threadStream(bytes, length));
    if (stream === 0) return -1;
    opened = threadOpenStream(factory, stream, 0, 0, out);
    threadRelease(stream);
  }
  if (opened < 0) return -1;
  const decoder = mem.readUsize(out, 0), framed = threadFrame(decoder, 0, out);
  threadRelease(decoder);
  if (framed < 0) return -1;
  const frame = mem.readUsize(out, 0);
  mem.writeUsize(job, WIN_JOB_FRAME, frame);
  if (threadSize(frame, job + WIN_JOB_WIDTH, job + WIN_JOB_HEIGHT) < 0) return -1;
  mem.writeI32(job, WIN_JOB_LIES, ntuiPictureLies(job, frame));
  return 2;
}
// The first picture of a kind loads who reads that kind, which can take a third of a second: what was downloaded is opened here too.
export function ntuiOpenPicture(job: usize): usize {
  const entered = threadComEnter(0, 0), state = ntuiPictureOpened(job);
  if (entered >= 0) threadComLeave();
  mem.writeI32(job, WIN_JOB_STATE, state);
  return 0;
}
// SOURCE is let go, and what was made of it takes its place. 0 when there is nothing.
function ntuiPictureStep(job: usize, source: usize, result: i32): usize {
  threadRelease(source);
  return result < 0 ? 0 : mem.readUsize(job, WIN_JOB_OUT);
}
// A photo has no alpha and is made smaller as it is read. In the rest the colors are multiplied first, or those of what is not seen would show.
function ntuiPictureSmaller(job: usize, frame: usize): usize {
  const out = job + WIN_JOB_OUT, factory = mem.readUsize(job, WIN_JOB_FACTORY);
  let source = frame;
  const photo = threadFormat(source, out) >= 0 && mem.readUsize(out, 0) === mem.readUsize(job, WIN_JOB_PHOTO) && mem.readUsize(out, 8) === mem.readUsize(job, WIN_JOB_PHOTO + 8);
  if (!photo) source = ntuiPictureStep(job, source, threadConvert(job + WIN_JOB_SOFT, source, out));
  if (source === 0) return 0;
  if (threadScaler(factory, out) < 0) return ntuiPictureStep(job, source, -1);
  const scaler = mem.readUsize(out, 0), scaled = threadScale(scaler, source, mem.readU32(job, WIN_JOB_ACROSS), mem.readU32(job, WIN_JOB_DOWN), FANT);
  mem.writeUsize(out, 0, scaler);
  if (scaled < 0) threadRelease(scaler);
  return ntuiPictureStep(job, source, scaled);
}
// Turned from memory: from the file, each column would read it all again.
function ntuiPictureTurned(job: usize, upright: usize): usize {
  const out = job + WIN_JOB_OUT, factory = mem.readUsize(job, WIN_JOB_FACTORY);
  const source = ntuiPictureStep(job, upright, threadHold(factory, upright, ON_LOAD, out));
  if (source === 0) return 0;
  if (threadTurner(factory, out) < 0) return ntuiPictureStep(job, source, -1);
  const turner = mem.readUsize(out, 0), turned = threadTurn(turner, source, mem.readU32(job, WIN_JOB_TURN));
  mem.writeUsize(out, 0, turner);
  if (turned < 0) threadRelease(turner);
  return ntuiPictureStep(job, source, turned);
}
export function ntuiDecodePicture(job: usize): usize {
  const entered = threadComEnter(0, 0), out = job + WIN_JOB_OUT, stride = mem.readU32(job, WIN_JOB_WIDTH) * 4;
  let state = -1, source = mem.readUsize(job, WIN_JOB_FRAME);
  if (mem.readU32(job, WIN_JOB_ACROSS) !== 0) source = ntuiPictureSmaller(job, source);
  if (source !== 0) source = ntuiPictureStep(job, source, threadConvert(job + WIN_JOB_FORMAT, source, out));
  if (source !== 0 && mem.readU32(job, WIN_JOB_TURN) !== 0) source = ntuiPictureTurned(job, source);
  if (source !== 0) {
    if (threadCopy(source, 0, stride, stride * mem.readU32(job, WIN_JOB_HEIGHT), mem.readUsize(job, WIN_JOB_TEXELS)) >= 0) state = readyState(mem.readUsize(job, WIN_JOB_TEXELS), stride * mem.readU32(job, WIN_JOB_HEIGHT));
    threadRelease(source);
  }
  if (entered >= 0) threadComLeave();
  mem.writeI32(job, WIN_JOB_STATE, state);
  return 0;
}
abi.c(ntuiOpenPicture);
abi.c(ntuiDecodePicture);
