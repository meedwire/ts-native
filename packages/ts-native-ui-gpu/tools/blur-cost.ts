// What the ways of a blur cost to the GPU (documentation/reference/UI_FILTERS_DECISION.md). Each runs REPEAT times in one submit, and the clock
// is stopped when the GPU says it is done.
//   BLUR <area> <way> <us of one>
import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { toolNowMicros } from "@meedwire/native-webgpu/tools/tool-clock";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUShaderStage, GPUTextureUsage, requestAdapter } from "@meedwire/native-webgpu";
import type { GPUBindGroup, GPUDevice, GPURenderPipeline, GPUTexture, GPUTextureView } from "@meedwire/native-webgpu";

const REPEAT = 100, ROUNDS = 5;
const COST_WGSL = `
struct Step { along: vec2f, taps: f32, off: f32, w: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> s: Step;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler;
struct V { @builtin(position) position: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let c = vec2f(f32(i & 1u), f32((i >> 1u) & 1u));
  var out: V;
  out.position = vec4f(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
  out.uv = c;
  return out;
}
fn at(uv: vec2f) -> vec4f { return textureSampleLevel(picture, smooth_, uv, 0.0); }
@fragment fn copy(in: V) -> @location(0) vec4f { return at(in.uv); }
@fragment fn four(in: V) -> @location(0) vec4f {
  let o = s.along;
  return (at(in.uv + o) + at(in.uv - o) + at(in.uv + vec2f(o.x, -o.y)) + at(in.uv + vec2f(-o.x, o.y))) * 0.25;
}
@fragment fn gauss(in: V) -> @location(0) vec4f {
  var sum = at(in.uv) * s.off;
  let last = i32(s.taps);
  for (var i = 0; i < last; i++) { let w = s.w[i].xy; sum = sum + (at(in.uv + s.along * w.x) + at(in.uv - s.along * w.x)) * w.y; }
  return sum;
}
@fragment fn down(in: V) -> @location(0) vec4f {
  let o = s.along;
  return (at(in.uv) * 4.0 + at(in.uv + o) + at(in.uv - o) + at(in.uv + vec2f(o.x, -o.y)) + at(in.uv + vec2f(-o.x, o.y))) / 8.0;
}
@fragment fn up(in: V) -> @location(0) vec4f {
  let o = s.along * 0.5;
  return (at(in.uv + vec2f(-o.x * 2.0, 0.0)) + at(in.uv + vec2f(o.x * 2.0, 0.0)) + at(in.uv + vec2f(0.0, o.y * 2.0)) + at(in.uv + vec2f(0.0, -o.y * 2.0))
    + (at(in.uv + o) + at(in.uv - o) + at(in.uv + vec2f(o.x, -o.y)) + at(in.uv + vec2f(-o.x, o.y))) * 2.0) / 12.0;
}
`;
interface Pass { pipeline: GPURenderPipeline; group: GPUBindGroup; view: GPUTextureView; clear: boolean }

class Cost {
  device: GPUDevice;
  constructor(device: GPUDevice) { this.device = device; }
  passes: Pass[] = [];
  texture(width: number, height: number): GPUTexture {
    return this.device.createTexture({ size: { width: Math.max(1, Math.ceil(width)), height: Math.max(1, Math.ceil(height)) }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  }
}
async function main(): Promise<void> {
  const adapter = await requestAdapter();
  if (adapter === null) { console.log("NO_ADAPTER"); return; }
  const device: GPUDevice = await adapter.requestDevice(), cost = new Cost(device), module = device.createShaderModule({ code: COST_WGSL });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" }), pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const program = (entryPoint: string): GPURenderPipeline => device.createRenderPipeline({
    layout: pipelineLayout, vertex: { module, entryPoint: "vs", buffers: [] }, fragment: { module, entryPoint, targets: [{ format: "rgba8unorm" }] }, primitive: { topology: "triangle-strip" },
  });
  const copy = program("copy"), four = program("four"), gauss = program("gauss"), down = program("down"), up = program("up");
  const add = (pipeline: GPURenderPipeline, from: GPUTexture, to: GPUTexture, x: number, y: number, sigma: number): void => {
    const data = new Float32Array(36), uniform = device.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    data[0] = x; data[1] = y;
    if (sigma > 0) {
      const radius = Math.ceil(sigma * 3), weigh = (i: number): number => Math.exp(-i * i / (2 * sigma * sigma));
      let all = 1, taps = 0;
      for (let i = 1; i <= radius; i++) all += 2 * weigh(i);
      for (let i = 1; i <= radius; i += 2) {
        const a = weigh(i), b = i + 1 <= radius ? weigh(i + 1) : 0;
        data[4 + taps * 4] = i + b / (a + b);
        data[5 + taps * 4] = (a + b) / all;
        taps += 1;
      }
      data[2] = taps;
      data[3] = 1 / all;
    }
    device.queue.writeBuffer(uniform, 0, data);
    const group = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uniform, offset: 0, size: 144 } }, { binding: 1, resource: from.createView() }, { binding: 2, resource: sampler }] });
    cost.passes.push({ pipeline, group, view: to.createView(), clear: true });
  };
  const measure = async (name: string, way: string): Promise<void> => {
    let best = 1e12;
    const back = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), dot = device.createTexture({ size: { width: 1, height: 1 }, format: "rgba8unorm", usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
    for (let round = 0; round < ROUNDS; round++) {
      const start = toolNowMicros(), encoder = device.createCommandEncoder();
      for (let i = 0; i < REPEAT; i++) for (const one of cost.passes) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: one.view, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" }] });
        pass.setPipeline(one.pipeline);
        pass.setBindGroup(0, one.group);
        pass.draw(4);
        pass.end();
      }
      encoder.copyTextureToBuffer({ texture: dot }, { buffer: back, bytesPerRow: 256 }, { width: 1, height: 1 });
      device.queue.submit([encoder.finish()]);
      await back.mapAsync(GPUMapMode.READ);
      back.unmap();
      best = Math.min(best, (toolNowMicros() - start) / REPEAT);
    }
    console.log("BLUR " + name + " " + way + " " + Math.round(best * 10) / 10 + " us, " + cost.passes.length + " passes");
    cost.passes = [];
  };
  const areas = [["sheet", 1080, 2400], ["bar", 1080, 250]] as const;
  for (const area of areas) {
    const name = area[0], w = area[1], h = area[2], page = cost.texture(w, h), other = cost.texture(w, h);
    add(copy, page, other, 0, 0, 0);
    await measure(name, "copy");
    for (const sigma of [4, 12, 32, 55]) {
      let s = 1;
      while (sigma / s > 4) s *= 2;
      if (s <= 4) {
        const flat = cost.texture(w, h), done = cost.texture(w, h);
        add(gauss, page, flat, 1 / w, 0, Math.min(sigma, 5));
        add(gauss, flat, done, 0, 1 / h, Math.min(sigma, 5));
        await measure(name, "whole sigma=" + sigma + (sigma > 5 ? " (cut at 5)" : ""));
      }
      let from = page, scale = 1;
      while (scale < s) {
        const by = s / scale >= 4 ? 4 : 2, next = cost.texture(w / (scale * by), h / (scale * by));
        add(by === 4 ? four : copy, from, next, scale / w, scale / h, 0);
        from = next;
        scale *= by;
      }
      const flat = cost.texture(w / s, h / s), done = cost.texture(w / s, h / s);
      add(gauss, from, flat, s / w, 0, sigma / s);
      add(gauss, flat, done, 0, s / h, sigma / s);
      await measure(name, "reduced sigma=" + sigma + " by " + s);
      const turns = sigma <= 4 ? 2 : sigma <= 12 ? 3 : 5;
      const steps: GPUTexture[] = [page];
      for (let i = 1; i <= turns; i++) { steps.push(cost.texture(w >> i, h >> i)); add(down, steps[i - 1]!, steps[i]!, (1 << (i - 1)) / w, (1 << (i - 1)) / h, 0); }
      for (let i = turns; i > 1; i--) add(up, steps[i]!, steps[i - 1]!, (1 << i) / w, (1 << i) / h, 0);
      await measure(name, "kawase sigma=" + sigma + " turns " + turns);
    }
  }
  console.log("BLUR_COST_DONE");
}
async function run(): Promise<void> {
  try { await main(); } catch (e) { console.log("BLUR_COST_ERROR " + (e instanceof Error ? e.message : "?")); toolFail(); }
}
run();
