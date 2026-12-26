// E4 acceptance program for the swapchain path, Android only. There is no UI here to own a window, so
// the window comes from an AImageReader (a BufferQueue the program itself consumes): Vulkan presents
// into it exactly as it would into a SurfaceView, and the frame is read back from the reader.
//
//   ADAPTER <name>
//   SURFACE <width> <height>
//   PX <x> <y> <r> <g> <b> <a>
//   SURFACE_DONE
import "./platform-init.ts";
import { console } from "native:console";
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { library } from "native:link";
import { mem } from "native:mem";
import { GPUBufferUsage, GPUTextureUsage } from "../src/api.ts";
import { createVulkanDeviceSync } from "../src/vulkan/device.ts";

library("mediandk");

const readerLib = foreign.lib("c");
const AImageReader_newWithUsage = readerLib.fn<(width: i32, height: i32, format: i32, usage: usize, maxImages: i32, out: ptr) => i32>("AImageReader_newWithUsage");
const AImageReader_getWindow = readerLib.fn<(reader: ptr, out: ptr) => i32>("AImageReader_getWindow");
const AImageReader_acquireLatestImage = readerLib.fn<(reader: ptr, out: ptr) => i32>("AImageReader_acquireLatestImage");
const AImage_delete = readerLib.fn<(image: ptr) => void>("AImage_delete");
const readerMmap = readerLib.fn<(addr: ptr, len: number, prot: i32, flags: i32, fd: i32, off: number) => ptr>("mmap");
const readerUsleep = readerLib.fn<(microseconds: u32) => i32>("usleep");

const SIZE = 8;

const SHADER =
  "struct VsOut { @builtin(position) position: vec4f, @location(0) color: vec4f };\n" +
  "@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {\n" +
  "  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0));\n" +
  "  var c = array<vec4f, 3>(vec4f(1.0, 0.0, 0.0, 1.0), vec4f(0.0, 1.0, 0.0, 1.0), vec4f(0.0, 0.0, 1.0, 1.0));\n" +
  "  var o: VsOut;\n" +
  "  o.position = vec4f(p[i], 0.0, 1.0);\n" +
  "  o.color = c[i];\n" +
  "  return o;\n" +
  "}\n" +
  "@fragment fn fs(in: VsOut) -> @location(0) vec4f { return in.color; }\n";

function copyOut(address: number, length: number): ArrayBuffer {
  const out = new ArrayBuffer(length);
  const view = new Uint8Array(out);
  for (let i = 0; i < length; i++) view[i] = mem.readU8(address, i);
  return out;
}

function run(): void {
  const device = createVulkanDeviceSync();
  if (device === null) {
    console.log("NO_ADAPTER");
    return;
  }
  console.log("ADAPTER " + device.name);
  const scratch = readerMmap(0, 4096, 3, 0x22, -1, 0);
  // AIMAGE_FORMAT_RGBA_8888 = 1; usage: CPU_READ_OFTEN (3) so the frame can be read back, GPU_COLOR_OUTPUT (0x200) for Vulkan.
  const created = AImageReader_newWithUsage(SIZE, SIZE, 1, 0x203, 4, scratch);
  if (created !== 0) {
    console.log("ERROR AImageReader_newWithUsage " + created);
    return;
  }
  const reader = mem.readUsize(scratch, 0);
  AImageReader_getWindow(reader, scratch);
  const window = mem.readUsize(scratch, 0);

  const surface = device.createSurface(window);
  surface.configure("rgba8unorm", SIZE, SIZE, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC);
  console.log("SURFACE " + surface.actualWidth + " " + surface.actualHeight);

  const module = device.createShaderModule({ code: SHADER });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
  });
  const texture = surface.getCurrentTexture();
  const readback = device.createBuffer({ size: 256 * SIZE, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  // Two encoders overlap a synchronous zero-image upload. Retire both
  // before the surface draw: only the first completed handle fits the slot.
  const first = device.createCommandEncoder();
  const transient = device.createTexture({
    size: { width: 2, height: 2 }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const second = device.createCommandEncoder();
  const original = first.finish();
  const handle = original.handle;
  const extra = second.finish();
  if (handle === extra.handle) throw new Error("overlapping encoders share a command buffer");
  device.queue.submit([original, extra]);
  device.queue.completePending();
  transient.destroy();
  const encoder = device.createCommandEncoder();
  if (encoder.cb !== handle) throw new Error("expected a recycled primary command buffer");
  let rejected = false;
  try {
    device.queue.submit([original]);
  } catch (error) {
    rejected = error instanceof Error && error.message.includes("only be submitted once");
  }
  if (!rejected) throw new Error("a completed command buffer was accepted twice");
  console.log("COMMAND_REUSE " + device.commandAllocations + " " + device.commandReuses);
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: texture.createView(), clearValue: { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }, loadOp: "clear", storeOp: "store" }],
  });
  pass.setPipeline(pipeline);
  pass.draw(3);
  pass.end();
  // The swapchain image itself, read back before it is presented.
  encoder.copyTextureToBuffer({ texture }, { buffer: readback, bytesPerRow: 256 }, { width: SIZE, height: SIZE });
  device.queue.submit([encoder.finish()]);
  // `submit` does not wait for the GPU, and the readback memory is read directly here.
  device.queue.completePending();
  const bytes = new Uint8Array(readback.contents === 0 ? new ArrayBuffer(1) : copyOut(readback.contents, 256 * SIZE));
  const probes = [0, 7, 1, 5, 2, 6, 3, 4, 7, 0, 5, 1, 6, 0, 0, 0, 7, 7, 3, 3];
  for (let i = 0; i < probes.length; i += 2) {
    const x = probes[i]!;
    const y = probes[i + 1]!;
    const o = y * 256 + x * 4;
    console.log("PX " + x + " " + y + " " + bytes[o]! + " " + bytes[o + 1]! + " " + bytes[o + 2]! + " " + bytes[o + 3]!);
  }

  // The presented buffer reaches the reader asynchronously.
  let image = 0;
  let status = -1;
  for (let attempt = 0; attempt < 200 && image === 0; attempt++) {
    status = AImageReader_acquireLatestImage(reader, scratch);
    if (status === 0) image = mem.readUsize(scratch, 0);
    else readerUsleep(10000);
  }
  console.log("PRESENTED " + (image !== 0 ? "yes" : "no status=" + status));
  if (image !== 0) AImage_delete(image);
  console.log("SURFACE_DONE");
}

try {
  run();
} catch (e) {
  console.log("ERROR " + (e instanceof Error ? e.message : "unknown"));
}
