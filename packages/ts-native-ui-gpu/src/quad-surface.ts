// The window of the system on macOS: a CAMetalLayer the host made, and pictures by ImageIO.
// `quad-surface.android.ts` is the same for an ANativeWindow.
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import type { PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { createMetalDeviceSync } from "@meedwire/native-webgpu/metal/device";
import type { MetalDevice, MetalSurface } from "@meedwire/native-webgpu/metal/device";
import { autoreleasepool } from "apple:Foundation";

// How the system reads a picture (`ts-native-ui-macos/src/pictures.ts`).
export interface PictureSystem {
  open(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined;
  state(file: PictureFile): number;
  close(file: PictureFile): void;
}

let quadPictures: PictureSystem | undefined = undefined;

export function setPictureReader(pictures: PictureSystem): void { quadPictures = pictures; }
export function openPicture(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined {
  return bytes === undefined && source.indexOf("..") >= 0 ? undefined : quadPictures?.open(source, bytes, most);
}
export function pictureState(file: PictureFile): number { return quadPictures?.state(file) ?? -1; }
export function closePicture(file: PictureFile): void { quadPictures?.close(file); }
// Metal keeps what it compiled by itself.
export function keepPrograms(): void {}
export function quadSurfaceFormat(): GPUTextureFormat { return "bgra8unorm"; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, through: boolean): QuadSurface | undefined {
  const device = createMetalDeviceSync();
  return device === null || handle === 0 ? undefined : new QuadSurface(device, device.createSurface(handle), through);
}
/** Where one window draws. */
export class QuadSurface {
  constructor(readonly device: MetalDevice, readonly own: MetalSurface, readonly through: boolean) {}
  fitTo(width: number, height: number): void {
    if (width > 0 && height > 0) this.own.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT, this.through ? "premultiplied" : "opaque");
  }
  // SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
  presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
    settle();
    const { device, own } = this;
    // A frame is many calls of Metal, and one pool serves all of them.
    autoreleasepool(() => {
      const texture = own.nextTexture();
      // Not shown: `QuadWindow` asks again.
      if (texture === null) return;
      const encoder = device.createCommandEncoder();
      record(device, texture.createView(), encoder);
      device.queue.submit([encoder.finish()]);
    });
  }
  // The window is gone: so are the pictures it was shown with.
  giveBack(): void {
    this.own.current?.destroy();
    this.own.current = null;
  }
}
