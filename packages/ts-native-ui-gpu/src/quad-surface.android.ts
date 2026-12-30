// The window of the system on Android: an ANativeWindow, the bitmaps of the fonts linked in the library, and pictures from the assets of
// the app. `quad-surface.ts` is the same for a CAMetalLayer.
import { foreign } from "native:ffi";
import type { i32, JNIEnv, jobject, ptr } from "native:ffi";
import { mem } from "native:mem";
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import { createVulkanDeviceSync } from "@meedwire/native-webgpu/vulkan/device";
import type { VulkanDevice, VulkanSurface } from "@meedwire/native-webgpu/vulkan/device";
import { keepPipelinesIn } from "@meedwire/native-webgpu/vulkan/pipeline-cache";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { FILTER_STAGES } from "./generated/filter-spirv.ts";
import { QUAD_STAGES } from "./generated/quad-spirv.ts";
import { hasPictureAssets, setPictureAssets } from "./quad-picture-file.android.ts";
import { ntuiPictureThread } from "./quad-picture-thread.android.ts";
import { FILTER_WGSL, QUAD_WGSL } from "./quad-shader.ts";

export { closePicture, openPicture, pictureState } from "./quad-picture-file.android.ts";

const surfaceAndroid = foreign.lib("android");
const surfaceFromJava = surfaceAndroid.fn<(env: JNIEnv, surface: jobject) => ptr>("ANativeWindow_fromSurface");
const surfaceRelease = surfaceAndroid.fn<(window: ptr) => void>("ANativeWindow_release");
const assetsFromJava = surfaceAndroid.fn<(env: JNIEnv, manager: jobject) => ptr>("AAssetManager_fromJava");
const surfaceJni = foreign.table("jni", { receiver: 0 });
const surfacePin = surfaceJni.fn<(env: JNIEnv, object: jobject) => jobject>("NewGlobalRef");
const surfaceDl = foreign.lib("dl");
const surfaceOwner = surfaceDl.fn<(address: ptr, out: ptr) => i32>("dladdr");

let quadDevice: VulkanDevice | null = null;
let quadFormat: GPUTextureFormat = "rgba8unorm";

export function quadWindowFromJava(env: JNIEnv, surface: jobject): number { return mem.addr(surfaceFromJava(env, surface)); }
export function quadPinned(env: JNIEnv, object: jobject): jobject { return surfacePin(env, object); }
// The manager needs a live Java reference for as long as it is used: the whole life of the process.
export function setQuadAssets(env: JNIEnv, manager: jobject): void {
  if (!hasPictureAssets()) setPictureAssets(mem.addr(assetsFromJava(env, surfacePin(env, manager))));
}

// The programs of the GPU stay in a folder of the app that the system empties when it changes the app or itself.
export function setProgramFolder(folder: string): void { keepPipelinesIn(folder + "/gpu-programs.bin"); }
export function keepPrograms(): void { quadDevice?.pipelines.save(); }
export function quadSurfaceFormat(): GPUTextureFormat { return quadFormat; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, through: boolean): QuadSurface | undefined {
  if (quadDevice === null) {
    addReadyShader(QUAD_WGSL, QUAD_STAGES);
    addReadyShader(FILTER_WGSL, FILTER_STAGES);
    quadDevice = createVulkanDeviceSync();
  }
  return quadDevice === null || handle === 0 ? undefined : new QuadSurface(quadDevice, quadDevice.createSurface(handle), handle, through);
}
/** Where one window draws. NATIVE: the window of the system, that this holds. */
export class QuadSurface {
  constructor(readonly device: VulkanDevice, readonly own: VulkanSurface, readonly native: number, readonly through: boolean) {}
  fitTo(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const alpha = this.through ? "premultiplied" : "opaque";
    try {
      this.own.configure(quadFormat, width, height, GPUTextureUsage.RENDER_ATTACHMENT, alpha);
    } catch (_error) {
      quadFormat = "bgra8unorm";
      this.own.configure(quadFormat, width, height, GPUTextureUsage.RENDER_ATTACHMENT, alpha);
    }
  }
  // A surface the system took in the middle of a frame is a frame that is not shown: the next one comes with the new surface.
  // SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
  presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
    settle();
    const { device, own } = this;
    try {
      const target = own.acquireForEncoding().createView(), encoder = device.createCommandEncoder();
      record(device, target, encoder);
      device.queue.submit([encoder.finish()]);
      // The window draws this picture itself and knows nothing of a GPU that is still at it.
      if (this.through) device.queue.completePending();
    } catch (_error) {}
  }
  giveBack(): void {
    this.own.destroy();
    surfaceRelease(this.native);
  }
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
