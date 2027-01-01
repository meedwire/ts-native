// Takes the picture of a page for `captureWindow` (`ts-native-ui/capture`). The page is drawn once more, in a texture, from what it was last
// shown with: nothing is asked of the screen, and the window may be covered. Only an app that imports `ts-native-ui/capture` has this.
import { mem } from "native:mem";
import { background } from "native:threads";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUDevice } from "@meedwire/native-webgpu";
import { registerCapture, type CaptureOptions, type WindowCapture } from "@meedwire/ts-native-ui/capture";
import { forgetRegion, reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { CaptureShrink } from "./capture-shrink.ts";
import { jpegOf, type RawPicture } from "./capture-thread.ts";
import type { QuadRenderer } from "./quad-renderer.ts";
import { quadSurfaceFormat } from "./quad-surface";
import { QuadWindow } from "./quad-window.ts";

// What the lines of a texture are aligned to when they are read.
const LINE = 256;

// Where the pixels wait for the thread. Kept for the next picture.
interface Shelf { address: number; bytes: number }
let freeShelf: Shelf | undefined = undefined;
let shrinkOf: CaptureShrink | undefined = undefined;

function shelfOf(bytes: number): Shelf {
  const kept = freeShelf;
  freeShelf = undefined;
  return kept !== undefined && kept.bytes >= bytes ? kept : { address: reserveRegion(bytes), bytes };
}

function shrinkOn(renderer: QuadRenderer): CaptureShrink {
  if (shrinkOf?.renderer !== renderer) shrinkOf = new CaptureShrink(renderer);
  return shrinkOf;
}

/** What is read of PAGE is read before this returns its promise. */
export async function captureOf(page: QuadWindow, device: GPUDevice, { maxWidth = 1600, quality = 0.7 }: CaptureOptions): Promise<WindowCapture> {
  const { screen, outerWidth: width, outerHeight: height } = page, format = quadSurfaceFormat();
  if (screen === undefined) throw new Error("captureWindow: the window has shown nothing yet");
  const across = Math.max(1, Math.min(width, Math.floor(maxWidth))), shrink = width / across, down = Math.max(1, Math.floor(height / shrink + 0.001));
  // Only what the JPEG takes is read back: the GPU makes the picture smaller.
  const row = Math.ceil(across * 4 / LINE) * LINE, bytes = row * down;
  const target = device.createTexture({ size: { width, height }, format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const back = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = device.createCommandEncoder();
  const count = page.paint(screen);
  page.record(count, page.stripsOf(screen, count), device, target.createView(), encoder);
  const renderer = QuadWindow.renderer;
  if (renderer === undefined) throw new Error("captureWindow: nothing draws the window");
  const made = shrinkOn(renderer).record(encoder, target, width, height, across, down, shrink);
  encoder.copyTextureToBuffer({ texture: made[made.length - 1]! }, { buffer: back, bytesPerRow: row }, { width: across, height: down });
  device.queue.submit([encoder.finish()]);
  // It is there when this returns; the promise only says so later.
  void back.mapAsync(GPUMapMode.READ);
  const shelf = shelfOf(bytes);
  mem.copy(shelf.address, mem.bytes(new Uint8Array(back.getMappedRange())), bytes);
  back.unmap();
  back.destroy();
  target.destroy();
  for (const one of made) one.destroy();
  const raw: RawPicture = { address: shelf.address, row, width: across, height: down, quality: Math.max(1, Math.min(100, Math.round(quality * 100))) };
  try {
    return { url: await background(() => jpegOf(raw)), width: across, height: down };
  } finally {
    forgetRegion(shelf.address, shelf.bytes);
    freeShelf = shelf;
  }
}

/** FIRST: the window the app starts with. What is done in another one (`quad-windows.ts`) is taken of that one. */
export function startCaptures(first: QuadWindow): void {
  // The system takes most of a second to compile the programs the first time an app ever uses them: not with the person waiting.
  QuadWindow.makeAtRest((renderer) => {
    if (shrinkOf?.renderer === renderer) return false;
    shrinkOn(renderer);
    return true;
  });
  registerCapture(async (options) => {
    const page = QuadWindow.working ?? first, device = page.surface?.device;
    if (device === undefined) throw new Error("captureWindow: the window is not open");
    return await captureOf(page, device, options);
  });
}
