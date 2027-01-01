// The picture of a page in the size that was asked for, made by the GPU: reading back every pixel of the window and averaging them in a loop took
// most of the time of `captureWindow`. It is the pass with which the blurs get a smaller picture (`fs_reduce`), so no shader is added for it.
import { mem } from "native:mem";
import { GPUBufferUsage, GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUBuffer, GPUCommandEncoder, GPURenderPipeline, GPUTexture, GPUTextureFormat } from "@meedwire/native-webgpu";
import { arenaAllocate } from "./arena.ts";
import type { QuadRenderer } from "./quad-renderer.ts";
import { FILTER_WGSL } from "./quad-shader.ts";

// What a pass takes: six times four numbers, as in `quad-filters.ts`. MOST: the passes of a picture, each at most four times smaller.
const PASS = 96, MOST = 8, BY = 4;
const WHITE = { r: 1, g: 1, b: 1, a: 1 }, CLEAR = { r: 0, g: 0, b: 0, a: 0 };
/** What the JPEG takes: the red first, whatever the window has. */
const OUT: GPUTextureFormat = "rgba8unorm";

export class CaptureShrink {
  readonly renderer: QuadRenderer;
  private readonly inside: GPURenderPipeline;
  private readonly last: GPURenderPipeline;
  private readonly passes: GPUBuffer;
  private readonly room: number;

  constructor(renderer: QuadRenderer) {
    const { device } = renderer, module = device.createShaderModule({ code: FILTER_WGSL, label: "ui-filter" });
    const pipeline = (format: GPUTextureFormat): GPURenderPipeline => device.createRenderPipeline({
      layout: renderer.pipelineLayout,
      vertex: {
        module, entryPoint: "vs_pass",
        buffers: [{ arrayStride: PASS, stepMode: "instance", attributes: [0, 1, 2, 3, 4, 5].map((i) => ({ format: "float32x4", offset: i * 16, shaderLocation: i })) }],
      },
      fragment: {
        module, entryPoint: "fs_reduce",
        // The colors come multiplied by the alpha. Where the page is open, what is under it is seen: white, in the last one.
        targets: [{
          format,
          blend: { color: { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" } },
        }],
      },
      primitive: { topology: "triangle-strip" },
      label: "ui-capture",
    });
    this.renderer = renderer;
    this.inside = pipeline(renderer.format);
    this.last = pipeline(OUT);
    this.passes = device.createBuffer({ size: PASS * MOST, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.room = mem.addr(arenaAllocate(PASS * MOST));
  }

  /**
   * Records how FROM becomes ACROSS by DOWN pixels, each from SHRINK of its own, opaque and with the red first. Returns the textures, which are to be
   * destroyed when it is done: the last one is the picture.
   */
  record(encoder: GPUCommandEncoder, from: GPUTexture, width: number, height: number, across: number, down: number, shrink: number): GPUTexture[] {
    const { device } = this.renderer, made: GPUTexture[] = [];
    let now = from, wide = width, high = height, left = shrink;
    for (let count = 0; count < MOST; count++) {
      const ends = left <= BY || count === MOST - 1, by = ends ? left : BY, x = ends ? across : Math.ceil(wide / BY), y = ends ? down : Math.ceil(high / BY), at = this.room + count * PASS;
      const to = device.createTexture({
        size: { width: x, height: y }, format: ends ? OUT : this.renderer.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | (ends ? GPUTextureUsage.COPY_SRC : GPUTextureUsage.TEXTURE_BINDING),
      });
      mem.fill(at, 0, PASS);
      mem.writeF32(at, 0, x * by);
      mem.writeF32(at, 4, y * by);
      mem.writeF32(at, 8, 1 / wide);
      mem.writeF32(at, 12, 1 / high);
      mem.writeF32(at, 16, wide);
      mem.writeF32(at, 20, high);
      // Four reads, each in the middle of a quarter of what becomes one pixel. In the same size they are all in the middle of it.
      mem.writeF32(at, 32, by > 1 ? by / 4 : 0);
      mem.writeF32(at, 36, by > 1 ? by / 4 : 0);
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: to.createView(), clearValue: ends ? WHITE : CLEAR, loadOp: "clear", storeOp: "store" }] });
      pass.setViewport(0, 0, x, y, 0, 1);
      pass.setScissorRect(0, 0, x, y);
      pass.setBindGroup(0, this.renderer.layerTables);
      pass.setVertexBuffer(0, this.passes);
      pass.setPipeline(ends ? this.last : this.inside);
      pass.setBindGroup(1, this.renderer.pictureOf(0, now).group);
      pass.draw(4, 1, 0, count);
      pass.end();
      made.push(to);
      if (ends) break;
      now = to;
      wide = x;
      high = y;
      left /= BY;
    }
    device.queue.writeBufferFromPointer(this.passes, 0, this.room, PASS * made.length);
    return made;
  }
}
