// What a window keeps on the GPU as it takes other sizes: draws a frame at each of 40 sizes, with a texture of the size of the
// window that is made and destroyed, as a renderer does with its layers. macOS only.
//
// Output lines (parsed by the test):
//   HELD <n> MB after <sizes> sizes
//   RESIZE_DONE
import { console } from "native:console";
import "native:string";
import { createDeviceSync, createNativeLayer } from "../src/platform.macos.ts";
import { GPUTextureUsage } from "../src/index.ts";

function run(): void {
  const device = createDeviceSync();
  if (device === null) {
    console.log("NO_ADAPTER");
    return;
  }
  const surface = device.createSurface(createNativeLayer());
  for (let i = 1; i <= 40; i++) {
    const width = 800 + i * 16, height = 600 + i * 8;
    surface.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT);
    const picture = device.createTexture({ size: { width, height }, format: "bgra8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const encoder = device.createCommandEncoder();
    const clearValue = { r: 0, g: 0, b: 0, a: 1 };
    encoder.beginRenderPass({ colorAttachments: [{ view: picture.createView(), clearValue, loadOp: "clear", storeOp: "store" }] }).end();
    encoder.beginRenderPass({ colorAttachments: [{ view: surface.getCurrentTexture().createView(), clearValue, loadOp: "clear", storeOp: "store" }] }).end();
    device.queue.submit([encoder.finish()]);
    picture.destroy();
    if (i === 1 || i === 40) console.log("HELD " + Math.round(device.handle.currentAllocatedSize / 1048576) + " MB after " + i + " sizes");
  }
  console.log("RESIZE_DONE");
}

run();
