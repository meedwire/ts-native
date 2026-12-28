// Feature probes for the WebGPU backend of the target platform, one off-screen 8x8 rgba8unorm render each: uniform buffer,
// vertex + index buffers, alpha blending, texture + sampler, an A8 (r8unorm) texture, scissor and dynamic uniform offsets.
// Prints `FEATURE <name> <r> <g> <b> <a>` (centre pixel) and the timings in microseconds:
//   TIME adapter-and-device-creation-us <n> | TIME frame-us-x20 <n> (20 frames incl. readback)
// The expected values are in `the table in WEBGPU_BACKEND.md` (the same program works on Metal and Vulkan).
import "./platform-init.ts";
import { toolNowMicros } from "./tool-clock.ts";
import { uploadRounds } from "./upload-rounds.ts";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUShaderStage, GPUTextureUsage, bufferBinding, requestAdapter } from "../src/index.ts";
import type { GPUDevice, GPURenderPipeline, GPUBindGroup, GPUTexture } from "../src/index.ts";

const SIZE = 8;

const VS_FULL =
  "struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f };\n" +
  "@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {\n" +
  "  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));\n" +
  "  var o: VsOut;\n  o.position = vec4f(p[i], 0.0, 1.0);\n  o.uv = vec2f(p[i].x * 0.5 + 0.5, 0.5 - p[i].y * 0.5);\n  return o;\n}\n";

const UNIFORM_SHADER = VS_FULL + "struct U { color: vec4f }\n@group(0) @binding(0) var<uniform> u: U;\n@fragment fn fs(in: VsOut) -> @location(0) vec4f { return u.color; }\n";

const TEXTURE_SHADER =
  VS_FULL + "@group(0) @binding(0) var t: texture_2d<f32>;\n@group(0) @binding(1) var s: sampler;\n@fragment fn fs(in: VsOut) -> @location(0) vec4f { return textureSample(t, s, in.uv); }\n";

const A8_SHADER =
  VS_FULL + "@group(0) @binding(0) var t: texture_2d<f32>;\n@group(0) @binding(1) var s: sampler;\n@fragment fn fs(in: VsOut) -> @location(0) vec4f { return vec4f(1.0, 1.0, 1.0, textureSample(t, s, in.uv).r); }\n";

const VERTEX_SHADER =
  "struct VsOut { @builtin(position) position: vec4f, @location(0) color: vec4f };\n" +
  "@vertex fn vs(@location(0) p: vec2f, @location(1) c: vec4f) -> VsOut { var o: VsOut; o.position = vec4f(p, 0.0, 1.0); o.color = c; return o; }\n" +
  "@fragment fn fs(in: VsOut) -> @location(0) vec4f { return in.color; }\n";

interface Context {
  device: GPUDevice;
  target: GPUTexture;
}

function pixelOf(bytes: Uint8Array, x: number, y: number): string {
  const o = y * 256 + x * 4;
  return bytes[o]! + " " + bytes[o + 1]! + " " + bytes[o + 2]! + " " + bytes[o + 3]!;
}

async function render(ctx: Context, name: string, pipeline: GPURenderPipeline, groups: GPUBindGroup[], draw: (pass: ReturnType<ReturnType<GPUDevice["createCommandEncoder"]>["beginRenderPass"]>) => void, px: number, py: number, dynamicGroups?: boolean): Promise<void> {
  const readback = ctx.device.createBuffer({ size: 256 * SIZE, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = ctx.device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: ctx.target.createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }],
  });
  pass.setPipeline(pipeline);
  for (let i = 0; i < groups.length; i++) if (!dynamicGroups) pass.setBindGroup(i, groups[i]!);
  draw(pass);
  pass.end();
  encoder.copyTextureToBuffer({ texture: ctx.target }, { buffer: readback, bytesPerRow: 256 }, { width: SIZE, height: SIZE });
  ctx.device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);
  console.log("FEATURE " + name + " " + pixelOf(new Uint8Array(readback.getMappedRange()), px, py));
  readback.unmap();
  readback.destroy();
}

function colorTargets(): { format: "rgba8unorm" }[] {
  return [{ format: "rgba8unorm" }];
}

// Each feature is its own async function: one large async body crashes at start on the Windows target.
async function featureUniform(ctx: Context): Promise<void> {
  const device = ctx.device;
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } }] });
  const uniformModule = device.createShaderModule({ code: UNIFORM_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module: uniformModule, entryPoint: "vs" },
    fragment: { module: uniformModule, entryPoint: "fs", targets: colorTargets() },
  });
  const uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(uniform, 0, new Float32Array([1, 0.5, 0, 1]));
  const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: bufferBinding(uniform) }] });
  await render(ctx, "uniform", pipeline, [group], (p) => p.draw(3), 4, 4);
  await render(ctx, "scissor-inside", pipeline, [group], (p) => {
    p.setScissorRect(0, 0, 4, 8);
    p.draw(3);
  }, 1, 4);
  await render(ctx, "scissor-outside", pipeline, [group], (p) => {
    p.setScissorRect(0, 0, 4, 8);
    p.draw(3);
  }, 6, 4);
  const f0 = toolNowMicros();
  for (let i = 0; i < 20; i++) await render(ctx, "frame-" + i, pipeline, [group], (p) => p.draw(3), 4, 4);
  console.log("TIME frame-us-x20 " + (toolNowMicros() - f0));
}

async function featureDynamic(ctx: Context): Promise<void> {
  const device = ctx.device;
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } }] });
  const module = device.createShaderModule({ code: UNIFORM_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: colorTargets() },
  });
  const buffer = device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, new Float32Array([1, 0, 0, 1]));
  device.queue.writeBuffer(buffer, 256, new Float32Array([0, 0, 1, 1]));
  const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: bufferBinding(buffer, 0, 16) }] });
  await render(ctx, "dynamic-offset-0", pipeline, [group], (p) => {
    p.setBindGroup(0, group, [0]);
    p.draw(3);
  }, 4, 4, true);
  await render(ctx, "dynamic-offset-256", pipeline, [group], (p) => {
    p.setBindGroup(0, group, [256]);
    p.draw(3);
  }, 4, 4, true);
}

async function featureVertexBlend(ctx: Context): Promise<void> {
  const device = ctx.device;
  const module = device.createShaderModule({ code: VERTEX_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: {
      module,
      entryPoint: "vs",
      buffers: [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float32x4" }] }],
    },
    fragment: {
      module,
      entryPoint: "fs",
      targets: [{ format: "rgba8unorm", blend: { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } } }],
    },
  });
  const vertices = device.createBuffer({ size: 96, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vertices, 0, new Float32Array([-1, -1, 1, 1, 1, 0.5, 1, -1, 1, 1, 1, 0.5, 1, 1, 1, 1, 1, 0.5, -1, 1, 1, 1, 1, 0.5]));
  const indices = device.createBuffer({ size: 16, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(indices, 0, new Uint16Array([0, 1, 2, 0, 2, 3, 0, 0]));
  await render(ctx, "vertex-index-blend", pipeline, [], (p) => {
    p.setVertexBuffer(0, vertices);
    p.setIndexBuffer(indices, "uint16");
    p.drawIndexed(6);
  }, 4, 4);
}

async function featureTextures(ctx: Context): Promise<void> {
  const device = ctx.device;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  });
  const sampler = device.createSampler({ magFilter: "nearest", minFilter: "nearest" });
  const tex = device.createTexture({ size: { width: 2, height: 2 }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: tex }, new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255]), { bytesPerRow: 8 }, { width: 2, height: 2 });
  const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: sampler }] });
  const module = device.createShaderModule({ code: TEXTURE_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: colorTargets() },
  });
  await render(ctx, "texture-top-left", pipeline, [group], (p) => p.draw(3), 1, 1);
  await render(ctx, "texture-bottom-right", pipeline, [group], (p) => p.draw(3), 6, 6);
  const a8 = device.createTexture({ size: { width: 2, height: 1 }, format: "r8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: a8 }, new Uint8Array([64, 255]), { bytesPerRow: 2 }, { width: 2, height: 1 });
  const a8Group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: a8.createView() }, { binding: 1, resource: sampler }] });
  const a8Module = device.createShaderModule({ code: A8_SHADER });
  const a8Pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module: a8Module, entryPoint: "vs" },
    fragment: { module: a8Module, entryPoint: "fs", targets: colorTargets() },
  });
  await render(ctx, "a8-left", a8Pipeline, [a8Group], (p) => p.draw(3), 1, 4);
  await render(ctx, "a8-right", a8Pipeline, [a8Group], (p) => p.draw(3), 6, 4);
}

// One encoder, four bind groups with different samplers: every draw must read its own sampler descriptor (the descriptor
// handles of the later groups are the heap start plus an offset).
async function featureMultiGroup(ctx: Context): Promise<void> {
  const device = ctx.device;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  });
  const nearest = device.createSampler({ magFilter: "nearest", minFilter: "nearest" });
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const tex = device.createTexture({ size: { width: 2, height: 1 }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: tex }, new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), { bytesPerRow: 8 }, { width: 2, height: 1 });
  const view = tex.createView();
  const groups = [
    device.createBindGroup({ layout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: nearest }] }),
    device.createBindGroup({ layout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: linear }] }),
    device.createBindGroup({ layout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: linear }] }),
    device.createBindGroup({ layout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: nearest }] }),
  ];
  const module = device.createShaderModule({ code: TEXTURE_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: colorTargets() },
  });
  const draw = (p: ReturnType<ReturnType<GPUDevice["createCommandEncoder"]>["beginRenderPass"]>): void => {
    for (let i = 0; i < 4; i++) {
      p.setBindGroup(0, groups[i]!);
      p.setScissorRect(i * 2, 0, 2, 8);
      p.draw(3);
    }
  };
  // pixel 1: nearest -> texel 0 (0); pixel 3: linear -> about 96; pixel 4: linear -> about 159; pixel 7: nearest -> texel 1 (255)
  await render(ctx, "multi-group-1", pipeline, [], draw, 1, 4, true);
  await render(ctx, "multi-group-3", pipeline, [], draw, 3, 4, true);
  await render(ctx, "multi-group-4", pipeline, [], draw, 4, 4, true);
  await render(ctx, "multi-group-7", pipeline, [], draw, 7, 4, true);
}

// Many small writes and then a frame, as the letters of a screen come: the writes go with the frame, not one by one. What is written last over the
// same texels stays, a texture may die before anything is sent, and one larger than all the others goes too.
async function featureUploads(ctx: Context): Promise<void> {
  const device = ctx.device;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  });
  const sampler = device.createSampler({ magFilter: "nearest", minFilter: "nearest" }), usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const module = device.createShaderModule({ code: TEXTURE_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: colorTargets() },
  });
  const tiles = device.createTexture({ size: { width: SIZE, height: SIZE }, format: "rgba8unorm", usage });
  const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: tiles.createView() }, { binding: 1, resource: sampler }] });
  const before = uploadRounds(), started = toolNowMicros();
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) device.queue.writeTexture({ texture: tiles, origin: { x, y } }, new Uint8Array([x * 30, y * 30, 7, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  device.queue.writeTexture({ texture: tiles, origin: { x: 2, y: 2 } }, new Uint8Array([9, 8, 200, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  const taken = toolNowMicros() - started, rounds = uploadRounds() - before;
  await render(ctx, "uploads-first", pipeline, [group], (p) => p.draw(3), 0, 0);
  await render(ctx, "uploads-middle", pipeline, [group], (p) => p.draw(3), 5, 3);
  await render(ctx, "uploads-over", pipeline, [group], (p) => p.draw(3), 2, 2);
  console.log("FEATURE uploads-rounds " + rounds);
  console.log("TIME uploads-us-x65 " + taken);
  const gone = device.createTexture({ size: { width: 4, height: 4 }, format: "rgba8unorm", usage });
  device.queue.writeTexture({ texture: gone }, new Uint8Array(64), { bytesPerRow: 16 }, { width: 4, height: 4 });
  gone.destroy();
  // 1200 x 1000: more than what is kept for the small ones.
  const wide = 1200, tall = 1000, texels = new Uint8Array(wide * tall * 4);
  for (let i = 0; i < texels.length; i += 4) { texels[i] = i < texels.length / 2 ? 50 : 150; texels[i + 3] = 255; }
  const large = device.createTexture({ size: { width: wide, height: tall }, format: "rgba8unorm", usage });
  device.queue.writeTexture({ texture: tiles }, new Uint8Array([1, 2, 3, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  device.queue.writeTexture({ texture: large }, texels, { bytesPerRow: wide * 4 }, { width: wide, height: tall });
  const largeGroup = device.createBindGroup({ layout, entries: [{ binding: 0, resource: large.createView() }, { binding: 1, resource: sampler }] });
  await render(ctx, "uploads-large-top", pipeline, [largeGroup], (p) => p.draw(3), 4, 1);
  await render(ctx, "uploads-large-bottom", pipeline, [largeGroup], (p) => p.draw(3), 4, 6);
  await render(ctx, "uploads-after-large", pipeline, [group], (p) => p.draw(3), 0, 0);
}

async function run(): Promise<void> {
  const t0 = toolNowMicros();
  const adapter = await requestAdapter();
  if (adapter === null) {
    console.log("NO_ADAPTER");
    return;
  }
  console.log("ADAPTER " + adapter.name);
  const device = await adapter.requestDevice();
  console.log("TIME adapter-and-device-creation-us " + (toolNowMicros() - t0));
  const target = device.createTexture({ size: { width: SIZE, height: SIZE }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const ctx: Context = { device, target };
  await featureUniform(ctx);
  await featureDynamic(ctx);
  await featureVertexBlend(ctx);
  await featureTextures(ctx);
  await featureMultiGroup(ctx);
  await featureUploads(ctx);
  console.log("FEATURES_DONE");
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.log("ERROR " + (e instanceof Error ? e.message : "unknown"));
  }
}

main();
