// What a frame costs to the processor: 3000 frames of 40 draws, each with its place in a uniform buffer, its texture and its
// scissor, as a renderer of an interface does. Count the instructions with `/usr/bin/time -l`: the clock also counts the GPU.
//
// Output lines:
//   FRAME <us> us
//   FRAME_COST_DONE
import "./platform-init.ts";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUShaderStage, GPUTextureUsage } from "../src/index.ts";
import { createDeviceSync } from "../src/index.ts";
import { toolNowMicros } from "./tool-clock.ts";

const SIZE = 64, FRAMES = 3000, DRAWS = 40, STEP = 256;
const SHADER =
  "@group(0) @binding(0) var<uniform> tint: vec4f;\n" +
  "@group(1) @binding(0) var picture: texture_2d<f32>;\n" +
  "@group(1) @binding(1) var near: sampler;\n" +
  "@vertex fn vs(@location(0) at: vec2f) -> @builtin(position) vec4f { return vec4f(at, 0.0, 1.0); }\n" +
  "@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f { return tint * textureSample(picture, near, at.xy / 64.0); }\n";

function run(): void {
  const device = createDeviceSync();
  if (device === null) {
    console.log("NO_ADAPTER");
    return;
  }
  const module = device.createShaderModule({ code: SHADER });
  const places = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } }] });
  const pictures = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [places, pictures] }),
    vertex: { module, entryPoint: "vs", buffers: [{ arrayStride: 8, attributes: [{ format: "float32x2", offset: 0, shaderLocation: 0 }] }] },
    fragment: { module, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
  });
  const target = device.createTexture({ size: { width: SIZE, height: SIZE }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT });
  const picture = device.createTexture({ size: { width: 4, height: 4 }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const tints = device.createBuffer({ size: DRAWS * STEP, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const corners = device.createBuffer({ size: 24, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(corners, 0, new Float32Array([-1, -1, 1, -1, -1, 1]));
  const tint = device.createBindGroup({ layout: places, entries: [{ binding: 0, resource: { buffer: tints, offset: 0, size: 16 } }] });
  const image = device.createBindGroup({ layout: pictures, entries: [{ binding: 0, resource: picture.createView() }, { binding: 1, resource: device.createSampler() }] });
  const color = new Float32Array([1, 0.5, 0.25, 1]);

  const start = toolNowMicros();
  for (let frame = 0; frame < FRAMES; frame++) {
    device.queue.writeBuffer(tints, 0, color);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }] });
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, corners);
    pass.setBindGroup(1, image);
    for (let i = 0; i < DRAWS; i++) {
      pass.setBindGroup(0, tint, [i * STEP]);
      pass.setScissorRect(i, i, SIZE - i, 8);
      pass.draw(3);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  console.log("FRAME " + (toolNowMicros() - start) / FRAMES + " us");
  console.log("FRAME_COST_DONE");
}

run();
