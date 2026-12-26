// The window of the system on Android: an ANativeWindow, the bitmaps of the fonts linked in the library, and pictures from the assets of
// the app. `quad-surface.ts` is the same for a CAMetalLayer.
import { abi, foreign } from "native:ffi";
import type { i32, JNIEnv, jobject, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import { createVulkanDeviceSync } from "@meedwire/native-webgpu/vulkan/device";
import type { VulkanDevice, VulkanSurface } from "@meedwire/native-webgpu/vulkan/device";
import { keepPipelinesIn } from "@meedwire/native-webgpu/vulkan/pipeline-cache";
import { addReadyShader } from "@meedwire/native-webgpu/vulkan/ready-shader";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { androidFaceAtlasPointer } from "./android-atlas.ts";
import { FILTER_STAGES } from "./generated/filter-spirv.ts";
import { QUAD_STAGES } from "./generated/quad-spirv.ts";
import { FILTER_WGSL, QUAD_WGSL } from "./quad-shader.ts";

// JOB and ASSET are of the one that reads it.
export interface PictureFile { width: number; height: number; address: number; job: number; asset: number }

const surfaceAndroid = foreign.lib("android");
const surfaceFromJava = surfaceAndroid.fn<(env: JNIEnv, surface: jobject) => ptr>("ANativeWindow_fromSurface");
const surfaceRelease = surfaceAndroid.fn<(window: ptr) => void>("ANativeWindow_release");
const assetsFromJava = surfaceAndroid.fn<(env: JNIEnv, manager: jobject) => ptr>("AAssetManager_fromJava");
const assetOpen = surfaceAndroid.fn<(manager: ptr, path: utf8, mode: i32) => ptr>("AAssetManager_open");
const assetLength = surfaceAndroid.fn<(asset: ptr) => usize>("AAsset_getLength");
const assetClose = surfaceAndroid.fn<(asset: ptr) => void>("AAsset_close");
const surfaceJni = foreign.table("jni", { receiver: 0 });
const surfacePin = surfaceJni.fn<(env: JNIEnv, object: jobject) => jobject>("NewGlobalRef");
const surfaceDl = foreign.lib("dl");
const surfaceSymbol = surfaceDl.fn<(library: ptr, symbol: utf8) => ptr>("dlsym");
const surfaceOwner = surfaceDl.fn<(address: ptr, out: ptr) => i32>("dladdr");
const surfaceLibc = foreign.lib("c");
const readerThreadCreate = surfaceLibc.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const threadJoin = surfaceLibc.fn<(thread: ptr, result: ptr) => i32>("pthread_join");
const pictureCreate = foreign.indirect<(asset: ptr, out: ptr) => i32>();
const pictureHeader = foreign.indirect<(decoder: ptr) => ptr>();
const pictureSide = foreign.indirect<(header: ptr) => i32>();
const pictureSet = foreign.indirect<(decoder: ptr, value: i32) => i32>();
const pictureDecode = foreign.indirect<(decoder: ptr, pixels: ptr, stride: usize, size: usize) => i32>();
const pictureDelete = foreign.indirect<(decoder: ptr) => void>();

let quadDevice: VulkanDevice | null = null;
let quadSurface: VulkanSurface | undefined = undefined;
let quadNative = 0;
let through = false;
let quadFormat: GPUTextureFormat = "rgba8unorm";
let quadAssets = 0;
let quadDecoderOut = 0;

export function quadWindowFromJava(env: JNIEnv, surface: jobject): number { return mem.addr(surfaceFromJava(env, surface)); }
export function quadPinned(env: JNIEnv, object: jobject): jobject { return surfacePin(env, object); }
// The manager needs a live Java reference for as long as it is used: the whole life of the process.
export function setQuadAssets(env: JNIEnv, manager: jobject): void {
  if (quadAssets === 0) quadAssets = mem.addr(assetsFromJava(env, surfacePin(env, manager)));
}

// Looked up among the libraries this one is linked to (`jnigraphics`, in the CMakeLists.txt of the host): one opened by hand is of the system,
// and its names are not seen from an app.
function decoderSymbol(name: string): number { return mem.addr(surfaceSymbol(0, name)); }
// What the thread of a picture is given: the function, its arguments, and where it says it is done.
const JOB = 64, J_DECODE = 0, J_DECODER = 8, J_TEXELS = 16, J_STRIDE = 24, J_BYTES = 32, J_STATE = 40, J_THREAD = 48, J_DELETE = 56;
function ntuiPictureThread(job: usize): usize {
  const failed = pictureDecode(mem.readUsize(job, J_DECODE), mem.readUsize(job, J_DECODER), mem.readUsize(job, J_TEXELS), mem.readUsize(job, J_STRIDE), mem.readUsize(job, J_BYTES));
  mem.writeI32(job, J_STATE, failed === 0 ? 1 : -1);
  return 0;
}
abi.c(ntuiPictureThread);

// Reads how large a picture of the app is and has it decoded by a thread. AImageDecoder came with API 30: without it pictures do not show.
export function openPicture(source: string): PictureFile | undefined {
  if (quadAssets === 0 || source.indexOf("..") >= 0) return undefined;
  if (quadDecoderOut === 0) quadDecoderOut = reserveRegion(16);
  const create = decoderSymbol("AImageDecoder_createFromAAsset"), asset = create === 0 ? 0 : mem.addr(assetOpen(quadAssets, source, 0));
  if (asset === 0) return undefined;
  if (pictureCreate(create, asset, quadDecoderOut) !== 0) {
    assetClose(asset);
    return undefined;
  }
  const decoder = mem.readUsize(quadDecoderOut, 0), header = mem.addr(pictureHeader(decoderSymbol("AImageDecoder_getHeaderInfo"), decoder)), free = decoderSymbol("AImageDecoder_delete");
  const width = pictureSide(decoderSymbol("AImageDecoderHeaderInfo_getWidth"), header), height = pictureSide(decoderSymbol("AImageDecoderHeaderInfo_getHeight"), header);
  if (!ntuiImageDecideDecode(assetLength(asset), width, height).allowed) {
    pictureDelete(free, decoder);
    assetClose(asset);
    return undefined;
  }
  // RGBA of 8 bits, colors not multiplied by the alpha.
  pictureSet(decoderSymbol("AImageDecoder_setAndroidBitmapFormat"), decoder, 1);
  pictureSet(decoderSymbol("AImageDecoder_setUnpremultipliedRequired"), decoder, 1);
  const bytes = width * height * 4, address = reserveRegion(bytes), job = reserveRegion(JOB);
  mem.writeUsize(job, J_DECODE, decoderSymbol("AImageDecoder_decodeImage"));
  mem.writeUsize(job, J_DECODER, decoder);
  mem.writeUsize(job, J_TEXELS, address);
  mem.writeUsize(job, J_STRIDE, width * 4);
  mem.writeUsize(job, J_BYTES, bytes);
  mem.writeUsize(job, J_DELETE, free);
  if (readerThreadCreate(job + J_THREAD, 0, foreign.addressOf(ntuiPictureThread), job) !== 0) mem.writeI32(job, J_STATE, -1);
  return { width, height, address, job, asset };
}
// 0 while it is decoded, 1 when its texels are there, -1 when they will not be.
export function pictureState(file: PictureFile): number { return mem.readI32(file.job, J_STATE); }
export function closePicture(file: PictureFile): void {
  if (mem.readUsize(file.job, J_THREAD) !== 0) threadJoin(mem.readUsize(file.job, J_THREAD), 0);
  pictureDelete(mem.readUsize(file.job, J_DELETE), mem.readUsize(file.job, J_DECODER));
  assetClose(file.asset);
  forgetRegion(file.job, JOB);
}

export function quadFaceAddress(face: number): number { return androidFaceAtlasPointer(face); }
// The programs of the GPU stay in a folder of the app that the system empties when it changes the app or itself.
export function setProgramFolder(folder: string): void { keepPipelinesIn(folder + "/gpu-programs.bin"); }
export function keepPrograms(): void { quadDevice?.pipelines.save(); }
export function quadSurfaceFormat(): GPUTextureFormat { return quadFormat; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, seeThrough: boolean): boolean {
  through = seeThrough;
  if (quadDevice === null) {
    addReadyShader(QUAD_WGSL, QUAD_STAGES);
    addReadyShader(FILTER_WGSL, FILTER_STAGES);
    quadDevice = createVulkanDeviceSync();
  }
  closeQuadSurface();
  if (quadDevice === null || handle === 0) return false;
  quadNative = handle;
  quadSurface = quadDevice.createSurface(handle);
  return true;
}
export function closeQuadSurface(): void {
  quadSurface?.destroy();
  quadSurface = undefined;
  if (quadNative !== 0) surfaceRelease(quadNative);
  quadNative = 0;
}
export function sizeQuadSurface(width: number, height: number): void {
  if (quadSurface === undefined || width <= 0 || height <= 0) return;
  try {
    quadSurface.configure(quadFormat, width, height, GPUTextureUsage.RENDER_ATTACHMENT, through ? "premultiplied" : "opaque");
  } catch (_error) {
    quadFormat = "bgra8unorm";
    quadSurface.configure(quadFormat, width, height, GPUTextureUsage.RENDER_ATTACHMENT, through ? "premultiplied" : "opaque");
  }
}
// A surface the system took in the middle of a frame is a frame that is not shown: the next one comes with the new surface.
// SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
export function presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
  settle();
  const device = quadDevice, surface = quadSurface;
  if (device === null || surface === undefined) return;
  try {
    const target = surface.acquireForEncoding().createView(), encoder = device.createCommandEncoder();
    record(device, target, encoder);
    device.queue.submit([encoder.finish()]);
    // The window draws this picture itself and knows nothing of a GPU that is still at it.
    if (through) device.queue.completePending();
  } catch (_error) {}
}

let quadLoaded = false;
// What only the load of the app runs (styles, pipelines, the tables of its modules) is most of the code that was read by then. Once, when
// the first page is still, the code leaves the memory of the process: what is still used comes back a page at a time from the library.
export function forgetLoadedCode(): void {
  if (quadLoaded) return;
  quadLoaded = true;
  const info = reserveRegion(4096);
  if (surfaceOwner(foreign.addressOf(ntuiPictureThread), info) === 0) return;
  // ELF64: the segments of the library, and the one that is code.
  const base = mem.readUsize(info, 8);
  if (mem.readU32(base, 0) !== 0x464c457f || (mem.readU32(base, 4) & 255) !== 2) return;
  const count = mem.readU32(base, 56) & 0xffff;
  for (let i = 0, at = base + mem.readUsize(base, 32); i < count; i++, at += 56) {
    if (mem.readU32(at, 0) !== 1 || (mem.readU32(at, 4) & 1) === 0) continue;
    const from = mem.readUsize(at, 16), page = from % 16384;
    forgetRegion(base + from - page, mem.readUsize(at, 40) + page);
  }
}
