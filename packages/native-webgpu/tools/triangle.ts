// E2/E4 acceptance program: renders a triangle into an offscreen texture through the WebGPU
// API of the target platform (macOS: WGSL -> MSL -> Metal; Android: WGSL -> SPIR-V -> Vulkan)
// and reads the pixels back.
//
// Output lines (parsed by the test):
//   ADAPTER <name>
//   PX <x> <y> <r> <g> <b> <a>      for a fixed set of probe pixels
//   TRIANGLE_DONE
import "./platform-init.ts";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, requestAdapter } from "../src/index.ts";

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

async function run(): Promise<void> {
  const adapter = await requestAdapter();
  if (adapter === null) {
    console.log("NO_ADAPTER");
    return;
  }
  console.log("ADAPTER " + adapter.name);
  const device = await adapter.requestDevice();

  const module = device.createShaderModule({ code: SHADER });
  const target = device.createTexture({
    size: { width: SIZE, height: SIZE },
    format: "rgba8unorm",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
  });

  const readback = device.createBuffer({
    size: SIZE * 256,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: target.createView(),
        clearValue: { r: 0.2, g: 0.4, b: 0.6, a: 0.8 },
        loadOp: "clear",
        storeOp: "store",
      },
    ],
  });
  pass.setPipeline(pipeline);
  pass.draw(3);
  pass.end();
  encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow: 256 }, { width: SIZE, height: SIZE });
  device.queue.submit([encoder.finish()]);

  await readback.mapAsync(GPUMapMode.READ);
  const bytes = new Uint8Array(readback.getMappedRange());
  // Interior pixels and pixels clearly outside the triangle (none on the shared diagonal).
  const probes = [0, 7, 1, 5, 2, 6, 3, 4, 7, 0, 5, 1, 6, 0, 0, 0, 7, 7, 3, 3];
  for (let i = 0; i < probes.length; i += 2) {
    const x = probes[i]!;
    const y = probes[i + 1]!;
    const o = y * 256 + x * 4;
    console.log("PX " + x + " " + y + " " + bytes[o]! + " " + bytes[o + 1]! + " " + bytes[o + 2]! + " " + bytes[o + 3]!);
  }
  readback.unmap();
  console.log("TRIANGLE_DONE");
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.log("ERROR " + (e instanceof Error ? e.message : "unknown"));
  }
}

main();
