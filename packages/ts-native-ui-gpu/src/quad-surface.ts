// The window of the system on macOS: a CAMetalLayer the host made, files of the bundle, and pictures by ImageIO.
// `quad-surface.android.ts` is the same for an ANativeWindow.
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { FACE_NAMES } from "@meedwire/ts-native-ui-engine/text/faces";
import { createMetalDeviceSync } from "@meedwire/native-webgpu/metal/device";
import type { MetalSurface } from "@meedwire/native-webgpu/metal/device";
import { autoreleasepool } from "apple:Foundation";

// JOB is where the host says how the reading of it goes.
export interface PictureFile { width: number; height: number; address: number; job: number }

const surfaceLibc = foreign.lib("c");
const surfaceOpen = surfaceLibc.fn<(path: utf8, flags: i32) => i32>("open");
const surfaceSeek = surfaceLibc.fn<(file: i32, at: usize, whence: i32) => usize>("lseek");
const surfaceMap = surfaceLibc.fn<(at: ptr, bytes: usize, protect: i32, flags: i32, file: i32, from: usize) => usize>("mmap");
const surfaceClose = surfaceLibc.fn<(file: i32) => i32>("close");
const faceAddresses: number[] = [];

let quadSurface: MetalSurface | undefined = undefined;
let through = false;
let quadResources = "";
let quadPictures = 0;
// Of the host: says how large a picture of the app is and has it decoded by a thread, to rgba8 whose colors are not multiplied by the alpha.
const pictureHost = foreign.indirect<(source: utf8, job: ptr) => i32>();
const JOB = 24, J_STATE = 0, J_WIDTH = 4, J_HEIGHT = 8, J_TEXELS = 16;

// Where the bitmaps of the fonts are, and the function that reads a picture.
export function setQuadResources(folder: string, pictures: number): void {
  quadResources = folder;
  quadPictures = pictures;
}
export function openPicture(source: string): PictureFile | undefined {
  if (quadPictures === 0 || source.indexOf("..") >= 0) return undefined;
  const job = reserveRegion(JOB);
  if (pictureHost(quadPictures, source, job) === 0) {
    forgetRegion(job, JOB);
    return undefined;
  }
  return { width: mem.readI32(job, J_WIDTH), height: mem.readI32(job, J_HEIGHT), address: mem.readUsize(job, J_TEXELS), job };
}
// 0 while it is decoded, 1 when its texels are there, -1 when they will not be.
export function pictureState(file: PictureFile): number { return mem.readI32(file.job, J_STATE); }
export function closePicture(file: PictureFile): void { forgetRegion(file.job, JOB); }
// Mapped, not read: only the pages of the glyphs in use come to memory.
export function quadFaceAddress(face: number): number {
  while (faceAddresses.length <= face) faceAddresses.push(0);
  if (faceAddresses[face] === 0) {
    const file = surfaceOpen(quadResources + "/font-atlas-" + FACE_NAMES[face]! + ".a8.bin", 0);
    if (file < 0) throw new Error("no bitmap of the font " + FACE_NAMES[face]!);
    faceAddresses[face] = surfaceMap(0, surfaceSeek(file, 0, 2), 1, 2, file, 0);
    surfaceClose(file);
  }
  return faceAddresses[face]!;
}
// Metal keeps what it compiled by itself.
export function keepPrograms(): void {}
export function quadSurfaceFormat(): GPUTextureFormat { return "bgra8unorm"; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, seeThrough: boolean): boolean {
  through = seeThrough;
  const device = createMetalDeviceSync();
  quadSurface = device === null || handle === 0 ? undefined : device.createSurface(handle);
  return quadSurface !== undefined;
}
export function closeQuadSurface(): void { quadSurface = undefined; }
export function sizeQuadSurface(width: number, height: number): void {
  if (width > 0 && height > 0) quadSurface?.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT, through ? "premultiplied" : "opaque");
}
// SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
export function presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
  settle();
  const device = createMetalDeviceSync(), surface = quadSurface;
  if (device === null || surface === undefined) return;
  // A frame is many calls of Metal, and one pool serves all of them.
  autoreleasepool(() => {
    const target = surface.getCurrentTexture().createView(), encoder = device.createCommandEncoder();
    record(device, target, encoder);
    device.queue.submit([encoder.finish()]);
  });
}
