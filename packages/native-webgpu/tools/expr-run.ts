// Runs the expression corpus (src/wgsl/expr-corpus.ts) on the WebGPU backend of the target
// platform: every case is a fragment shader that renders one vec4f into a 1x1 rgba32float
// target. Prints the four result floats of each case as bit patterns.
//
//   CASE <name> <hex8> <hex8> <hex8> <hex8>
//   CASE_ERROR <name> <message>
//   EXPR_DONE <count>
//
// The same program runs on macOS (WGSL -> MSL -> Metal) and on Android (WGSL -> SPIR-V ->
// Vulkan), so the two translators are checked against each other, and both against the
// values Chrome's WebGPU produces (fixtures/wgsl/expr-chrome.json).
import "./platform-init.ts";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUShaderStage, GPUTextureUsage, bufferBinding, requestAdapter } from "../src/index.ts";
import { EXPR_CASES, EXPR_UNIFORM_F, EXPR_UNIFORM_G, EXPR_UNIFORM_I, EXPR_UNIFORM_U, exprSource } from "../src/wgsl/expr-corpus.ts";

const HEX = "0123456789abcdef";

function hex8(v: number): string {
  let s = "";
  let rest = v;
  for (let i = 0; i < 8; i++) {
    s = HEX.charAt(rest % 16) + s;
    rest = Math.floor(rest / 16);
  }
  return s;
}

async function run(): Promise<void> {
  const adapter = await requestAdapter();
  if (adapter === null) {
    console.log("NO_ADAPTER");
    return;
  }
  const device = await adapter.requestDevice();
  const layoutEntry = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX, buffer: { type: "uniform" } }],
  });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [layoutEntry] });
  const uniform = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(uniform, 0, new Float32Array(EXPR_UNIFORM_F));
  device.queue.writeBuffer(uniform, 16, new Float32Array(EXPR_UNIFORM_G));
  device.queue.writeBuffer(uniform, 32, new Int32Array(EXPR_UNIFORM_I));
  // u32 values above 2^31 do not fit an Int32Array: write them as raw words.
  device.queue.writeBuffer(uniform, 48, new Uint32Array(EXPR_UNIFORM_U));
  const group = device.createBindGroup({ layout: layoutEntry, entries: [{ binding: 0, resource: bufferBinding(uniform) }] });
  const target = device.createTexture({ size: { width: 1, height: 1 }, format: "rgba32float", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const readback = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

  let done = 0;
  for (let i = 0; i < EXPR_CASES.length; i++) {
    const c = EXPR_CASES[i]!;
    try {
      const module = device.createShaderModule({ code: exprSource(c) });
      const pipeline = device.createRenderPipeline({
        layout,
        vertex: { module, entryPoint: "vs" },
        fragment: { module, entryPoint: "fs", targets: [{ format: "rgba32float" }] },
      });
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow: 256 }, { width: 1, height: 1 });
      device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      const words = new Uint32Array(readback.getMappedRange());
      console.log("CASE " + c.name + " " + hex8(words[0]!) + " " + hex8(words[1]!) + " " + hex8(words[2]!) + " " + hex8(words[3]!));
      readback.unmap();
      done++;
    } catch (e) {
      console.log("CASE_ERROR " + c.name + " " + (e instanceof Error ? e.message.split("\n")[0]! : "unknown"));
    }
  }
  console.log("EXPR_DONE " + done);
}

async function main(): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.log("ERROR " + (e instanceof Error ? e.message : "unknown"));
  }
}

main();
