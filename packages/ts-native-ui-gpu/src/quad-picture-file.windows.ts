// The pictures of Windows, by WIC. One of the app says at once how large it is, so that the page has its place; one that was downloaded is
// opened by a thread, because the first of its kind takes long. The texels always come from a thread.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { win32WriteGuid } from "@meedwire/native-win32/guid";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";
import {
  WIN_JOB, WIN_JOB_ACROSS, WIN_JOB_BYTES, WIN_JOB_DOWN, WIN_JOB_FACTORY, WIN_JOB_FORMAT, WIN_JOB_FRAME, WIN_JOB_HEIGHT, WIN_JOB_LENGTH, WIN_JOB_LIES, WIN_JOB_NAMES,
  WIN_JOB_PHOTO, WIN_JOB_SOFT, WIN_JOB_STATE, WIN_JOB_TEXELS, WIN_JOB_TURN, WIN_JOB_WIDTH, WIN_NAMES, WIN_NAMES_AS, WIN_NAMES_FACTORY, WIN_NAMES_LIES,
  ntuiDecodePicture, ntuiOpenPicture,
} from "./quad-picture-thread.windows.ts";

const pictureKernel = foreign.lib("kernel32");
const pictureWide = pictureKernel.fn<(page: u32, flags: u32, text: utf8, bytes: i32, out: ptr, room: i32) => i32>("MultiByteToWideChar");
const pictureThread = pictureKernel.fn<(security: ptr, stack: usize, start: ptr, argument: ptr, flags: u32, id: ptr) => ptr>("CreateThread");
const pictureClose = pictureKernel.fn<(handle: ptr) => i32>("CloseHandle");
const pictureComEnter = foreign.lib("ole32").fn<(reserved: ptr, flags: u32) => i32>("CoInitializeEx");
const pictureRelease = foreign.table("vtable", { receiver: 0 }).fn<(self: ptr) => u32>(2);
// What a thread does, on this one.
const pictureOpenHere = foreign.indirect<(job: usize) => usize>();

const PATH_ROOM = 4096;
// How the frame is turned for each orientation of EXIF (WICBitmapTransformOptions): 1, 2 and 3 are quarters of a turn to the right, 8 swaps
// left and right before that, and 16 top and bottom.
const TURNS = [0, 0, 8, 2, 16, 11, 1, 9, 3];

let resources = "", wideRoom = 0, namesRoom = 0, factoryKept = 0;
// Those that a thread is opening, and the largest side that each one is asked for.
const opening: { file: PictureFile; most: (width: number, height: number) => number }[] = [];

// Where the pictures of the app are.
export function setQuadResources(folder: string): void { resources = folder; }
// A text as the system reads it, until the next one is asked.
function pictureWideText(text: string): number {
  if (wideRoom === 0) wideRoom = reserveRegion(PATH_ROOM * 2);
  return pictureWide(65001, 0, text, -1, wideRoom, PATH_ROOM) > 0 ? wideRoom : 0;
}
// COM stays open here from the first picture on: what the threads make lasts as long as it.
function pictureNames(): number {
  if (namesRoom !== 0) return namesRoom;
  namesRoom = reserveRegion(WIN_NAMES);
  pictureComEnter(0, 0);
  win32WriteGuid(namesRoom + WIN_NAMES_FACTORY, "cacaf262-9370-4615-a13b-9f5539da4c0a");
  win32WriteGuid(namesRoom + WIN_NAMES_AS, "ec5ec8a9-c395-4314-9c77-54d7a935ff70");
  pictureWide(65001, 0, "System.Photo.Orientation", -1, namesRoom + WIN_NAMES_LIES, (WIN_NAMES - WIN_NAMES_LIES) / 2);
  return namesRoom;
}
// Says whether it started.
function pictureStart(what: ptr, job: number): boolean {
  mem.writeI32(job, WIN_JOB_STATE, 0);
  const thread = mem.addr(pictureThread(0, 0, what, job, 0, 0));
  if (thread !== 0) pictureClose(thread);
  return thread !== 0;
}
// The file of FILE is open: how large it is, and a thread for its texels. Without a size it is not to be shown.
function pictureOpened(file: PictureFile, length: number, most: (width: number, height: number) => number): void {
  const job = file.job, open = mem.readI32(job, WIN_JOB_STATE) === 2, frame = mem.readUsize(job, WIN_JOB_FRAME), factory = mem.readUsize(job, WIN_JOB_FACTORY);
  // The first one that a thread made is kept, and the others work with it.
  if (factoryKept === 0) factoryKept = factory;
  else if (factory !== 0 && factory !== factoryKept) pictureRelease(factory);
  mem.writeUsize(job, WIN_JOB_FACTORY, factoryKept);
  const frameWidth = open ? mem.readI32(job, WIN_JOB_WIDTH) : 0, frameHeight = open ? mem.readI32(job, WIN_JOB_HEIGHT) : 0;
  mem.writeI32(job, WIN_JOB_STATE, -1);
  if (!ntuiImageDecideDecode(length, frameWidth, frameHeight).allowed) {
    if (frame !== 0) pictureRelease(frame);
    return;
  }
  const lies = mem.readI32(job, WIN_JOB_LIES), aside = lies >= 5, width = aside ? frameHeight : frameWidth, height = aside ? frameWidth : frameHeight;
  const less = Math.min(1, most(width, height) / Math.max(width, height)), across = Math.max(1, Math.round(width * less)), down = Math.max(1, Math.round(height * less));
  file.width = width;
  file.height = height;
  file.across = across;
  file.down = down;
  file.room = across * down * 4;
  file.address = reserveRegion(file.room);
  mem.writeI32(job, WIN_JOB_WIDTH, across);
  mem.writeI32(job, WIN_JOB_HEIGHT, down);
  mem.writeI32(job, WIN_JOB_TURN, TURNS[lies] ?? 0);
  mem.writeUsize(job, WIN_JOB_TEXELS, file.address);
  if (across !== width || down !== height) {
    mem.writeI32(job, WIN_JOB_ACROSS, aside ? down : across);
    mem.writeI32(job, WIN_JOB_DOWN, aside ? across : down);
  }
  // RGBA of 8 bits, with the colors not multiplied by the alpha and multiplied, and the BGR of a photo.
  win32WriteGuid(job + WIN_JOB_FORMAT, "f5c7ad2d-6a8d-43dd-a7a8-a29935261ae9");
  win32WriteGuid(job + WIN_JOB_SOFT, "3cc4a650-a527-4d37-a916-3142c7ebedba");
  win32WriteGuid(job + WIN_JOB_PHOTO, "6fddc324-4e03-4bfe-b185-3d77768dc90c");
  if (!pictureStart(foreign.addressOf(ntuiDecodePicture), job)) {
    pictureRelease(frame);
    mem.writeI32(job, WIN_JOB_STATE, -1);
  }
}
// BYTES: what was downloaded; without them SOURCE is a path in the pictures of the app. MOST says the largest side to decode it to.
export function openPicture(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined {
  if (bytes === undefined ? source.indexOf("..") >= 0 || source.indexOf(":") >= 0 : bytes.length === 0) return undefined;
  const job = reserveRegion(WIN_JOB), file: PictureFile = { width: 0, height: 0, across: 0, down: 0, address: 0, room: 0, job };
  mem.writeUsize(job, WIN_JOB_NAMES, pictureNames());
  mem.writeUsize(job, WIN_JOB_FACTORY, factoryKept);
  if (bytes === undefined) {
    mem.writeUsize(job, WIN_JOB_BYTES, pictureWideText(resources + "\\" + source));
    pictureOpenHere(foreign.addressOf(ntuiOpenPicture), job);
    pictureOpened(file, 0, most);
    if (file.width > 0) return file;
    closePicture(file);
    return undefined;
  }
  const length = bytes.length, copy = reserveRegion(length);
  for (let i = 0; i < length; i++) mem.writeU8(copy, i, bytes[i] ?? 0);
  mem.writeUsize(job, WIN_JOB_BYTES, copy);
  mem.writeI32(job, WIN_JOB_LENGTH, length);
  opening.push({ file, most });
  if (!pictureStart(foreign.addressOf(ntuiOpenPicture), job)) mem.writeI32(job, WIN_JOB_STATE, -1);
  return file;
}
// 0 while it is decoded, 1 when its texels are there, -1 when they will not be, and 2, once, when one that was downloaded has its size.
export function pictureState(file: PictureFile): number {
  const state = mem.readI32(file.job, WIN_JOB_STATE);
  if (state === 0) return 0;
  const at = opening.findIndex((one) => one.file === file), one = opening[at];
  if (one === undefined) return state;
  opening.splice(at, 1);
  const length = mem.readI32(file.job, WIN_JOB_LENGTH);
  forgetRegion(mem.readUsize(file.job, WIN_JOB_BYTES), length);
  pictureOpened(file, length, one.most);
  return file.width > 0 ? 2 : -1;
}
export function closePicture(file: PictureFile): void { forgetRegion(file.job, WIN_JOB); }
