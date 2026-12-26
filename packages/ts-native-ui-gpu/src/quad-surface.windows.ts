// The window of the system on Windows: an HWND, files next to the program, and pictures by WIC. `quad-surface.ts` is the same for macOS.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import { createD3d12DeviceSync } from "@meedwire/native-webgpu/d3d12/device";
import type { D3D12Surface } from "@meedwire/native-webgpu/d3d12/device";
import { win32WriteGuid } from "@meedwire/native-win32/guid";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { FACE_NAMES } from "@meedwire/ts-native-ui-engine/text/faces";
import { WIN_JOB, WIN_JOB_FORMAT, WIN_JOB_FRAME, WIN_JOB_HEIGHT, WIN_JOB_OUT, WIN_JOB_STATE, WIN_JOB_TEXELS, WIN_JOB_WIDTH, ntuiDecodePicture } from "./quad-picture-thread.windows.ts";

export interface PictureFile { width: number; height: number; address: number; job: number }

const surfaceKernel = foreign.lib("kernel32");
const surfaceWide = surfaceKernel.fn<(page: u32, flags: u32, text: utf8, bytes: i32, out: ptr, room: i32) => i32>("MultiByteToWideChar");
const surfaceFile = surfaceKernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const surfaceMapping = surfaceKernel.fn<(file: ptr, security: ptr, protect: u32, high: u32, low: u32, name: ptr) => ptr>("CreateFileMappingW");
const surfaceView = surfaceKernel.fn<(mapping: ptr, access: u32, high: u32, low: u32, bytes: usize) => ptr>("MapViewOfFile");
const surfaceThread = surfaceKernel.fn<(security: ptr, stack: usize, start: ptr, argument: ptr, flags: u32, id: ptr) => ptr>("CreateThread");
const surfaceClose = surfaceKernel.fn<(handle: ptr) => i32>("CloseHandle");
const surfaceOle = foreign.lib("ole32");
const surfaceComEnter = surfaceOle.fn<(reserved: ptr, flags: u32) => i32>("CoInitializeEx");
const surfaceCreate = surfaceOle.fn<(what: ptr, outer: ptr, context: u32, as: ptr, out: ptr) => i32>("CoCreateInstance");
const surfaceCom = foreign.table("vtable", { receiver: 0 });
const surfaceRelease = surfaceCom.fn<(self: ptr) => u32>(2);
const pictureOpen = surfaceCom.fn<(factory: ptr, path: ptr, vendor: ptr, access: u32, options: u32, out: ptr) => i32>(3);
const pictureFrame = surfaceCom.fn<(decoder: ptr, index: u32, out: ptr) => i32>(13);
const pictureSize = surfaceCom.fn<(frame: ptr, width: ptr, height: ptr) => i32>(3);
const faceAddresses: number[] = [];
const PATH_ROOM = 4096, PICTURE_TEXELS = 1 << 26;

let quadSurface: D3D12Surface | undefined = undefined;
let through = false;
let quadResources = "", quadPath = 0, quadFactory = 0;

// Where the bitmaps of the fonts and the pictures of the app are.
export function setQuadResources(folder: string): void { quadResources = folder; }
// A path as the system reads it, until the next one is asked.
function resourcePath(path: string): number {
  if (quadPath === 0) quadPath = reserveRegion(PATH_ROOM * 2);
  return surfaceWide(65001, 0, quadResources + "\\" + path, -1, quadPath, PATH_ROOM) > 0 ? quadPath : 0;
}
function pictureFactory(): number {
  if (quadFactory !== 0) return quadFactory;
  const names = reserveRegion(64);
  surfaceComEnter(0, 0);
  win32WriteGuid(names, "cacaf262-9370-4615-a13b-9f5539da4c0a");
  win32WriteGuid(names + 16, "ec5ec8a9-c395-4314-9c77-54d7a935ff70");
  if (surfaceCreate(names, 0, 1, names + 16, names + 32) >= 0) quadFactory = mem.readUsize(names, 32);
  return quadFactory;
}
// Says at once how large the picture is, so that the page has its place, and leaves the texels to a thread.
export function openPicture(source: string): PictureFile | undefined {
  const path = source.indexOf("..") >= 0 || source.indexOf(":") >= 0 ? 0 : resourcePath(source), factory = path === 0 ? 0 : pictureFactory();
  if (factory === 0) return undefined;
  const job = reserveRegion(WIN_JOB), out = job + WIN_JOB_OUT;
  let frame = 0;
  if (pictureOpen(factory, path, 0, 0x80000000, 0, out) >= 0) {
    const decoder = mem.readUsize(out, 0);
    if (pictureFrame(decoder, 0, out) >= 0) frame = mem.readUsize(out, 0);
    surfaceRelease(decoder);
  }
  const sized = frame !== 0 && pictureSize(frame, job + WIN_JOB_WIDTH, job + WIN_JOB_HEIGHT) >= 0;
  const width = sized ? mem.readI32(job, WIN_JOB_WIDTH) : 0, height = sized ? mem.readI32(job, WIN_JOB_HEIGHT) : 0;
  if (width <= 0 || height <= 0 || width * height > PICTURE_TEXELS) {
    if (frame !== 0) surfaceRelease(frame);
    forgetRegion(job, WIN_JOB);
    return undefined;
  }
  const address = reserveRegion(width * height * 4);
  mem.writeUsize(job, WIN_JOB_FRAME, frame);
  mem.writeUsize(job, WIN_JOB_TEXELS, address);
  // RGBA of 8 bits, colors not multiplied by the alpha.
  win32WriteGuid(job + WIN_JOB_FORMAT, "f5c7ad2d-6a8d-43dd-a7a8-a29935261ae9");
  const thread = mem.addr(surfaceThread(0, 0, foreign.addressOf(ntuiDecodePicture), job, 0, 0));
  if (thread === 0) mem.writeI32(job, WIN_JOB_STATE, -1);
  else surfaceClose(thread);
  return { width, height, address, job };
}
// 0 while it is decoded, 1 when its texels are there, -1 when they will not be.
export function pictureState(file: PictureFile): number { return mem.readI32(file.job, WIN_JOB_STATE); }
export function closePicture(file: PictureFile): void { forgetRegion(file.job, WIN_JOB); }
// Mapped, not read: only the pages of the glyphs in use come to memory.
export function quadFaceAddress(face: number): number {
  while (faceAddresses.length <= face) faceAddresses.push(0);
  if (faceAddresses[face] === 0) {
    const name = "font-atlas-" + FACE_NAMES[face]! + ".a8.bin", file = surfaceFile(resourcePath(name), 0x80000000, 1, 0, 3, 0, 0), mapping = surfaceMapping(file, 0, 2, 0, 0, 0);
    const address = mem.addr(surfaceView(mapping, 4, 0, 0, 0));
    if (address === 0) throw new Error("no bitmap of the font: " + name);
    faceAddresses[face] = address;
    surfaceClose(mapping);
    surfaceClose(file);
  }
  return faceAddresses[face]!;
}
// Nothing is kept between two runs of the app yet.
export function keepPrograms(): void {}
export function quadSurfaceFormat(): GPUTextureFormat { return "bgra8unorm"; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, seeThrough: boolean): boolean {
  through = seeThrough;
  const device = createD3d12DeviceSync();
  quadSurface = device === null || handle === 0 ? undefined : device.createSurface(handle);
  return quadSurface !== undefined;
}
export function closeQuadSurface(): void { quadSurface = undefined; }
export function sizeQuadSurface(width: number, height: number): void {
  if (width > 0 && height > 0) quadSurface?.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT, through ? "premultiplied" : "opaque");
}
// SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
export function presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
  const device = createD3d12DeviceSync(), surface = quadSurface;
  if (device === null || surface === undefined) return;
  if (through) surface.beforePresent = settle;
  const target = surface.getCurrentTexture().createView(), encoder = device.createCommandEncoder();
  record(device, target, encoder);
  device.queue.submit([encoder.finish()]);
}
