// The filters of a frame: each patch the painter left (`box-tree/paint.ts`) is painted in a texture of its own, goes through its steps and is put
// on the screen by the quad that has it. Nothing of this exists before the first frame with a filter, and one without gives the textures back.
// A patch that looks as in the last frame keeps its picture. A large blur is made on a picture that is 2, 4, 8... times smaller: it always
// takes the same thirteen reads each way (documentation/reference/UI_FILTERS_DECISION.md has what that costs and how far it is from the exact one).
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { GPUBufferUsage, GPUTextureUsage, bufferBinding } from "@meedwire/native-webgpu";
import type { GPUBindGroup, GPUBuffer, GPUColor, GPUCommandEncoder, GPURenderPassEncoder, GPURenderPipeline, GPUShaderModule, GPUVertexAttribute } from "@meedwire/native-webgpu";
import { P_ALPHA, P_BLUR, P_COLOR, P_DX, P_DY, P_KIND, P_MORE, P_NUMBERS, STEP_BYTES, STEP_BLUR, STEP_MATRIX } from "@meedwire/ts-native-ui-engine/box-tree/filters";
import { BEHIND_CUT, G_PATCH, PATCH, PATCHES, PATCH_BEHIND, PT_BOX, PT_COUNT, PT_KIND, PT_PAGE, PT_STEPS, TINT_CUT } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { arenaAllocate } from "./arena.ts";
import { FILTER_WGSL } from "./quad-shader.ts";
import { CUT_BYTES, GLOBAL_BYTES, GROUP_BYTES, MATRIX_BYTES, QUAD_INSTANCE_BYTES, SPACE_BYTES } from "./quad-frame.ts";
import type { QuadFrame, QuadPicture } from "./quad-frame.ts";
import type { QuadRenderer } from "./quad-renderer.ts";

const PATCHED = 0, TINTED = 1, REDUCE = 2, BLUR = 3, MIRROR = 4, RECOLOR = 5, CAST = 6, OVER = 7;
const PROGRAMS = ["fs_patch", "fs_tint", "fs_reduce", "fs_blur", "fs_mirror", "fs_recolor", "fs_cast", "fs_over"];
// SEEN: the quad, then what `vs_seen` takes more. A PASS is six times four numbers; a step takes no more than PASSES_OF_STEP of them.
const SEEN = 124, PASS = 96, PASSES = 1024, PASSES_OF_STEP = 12;
// Where a table of the uniforms may start.
const REGION = 256;
const S_PART = 40, S_BOUNDS = 56, S_ROWS = 72, S_LESS = 120;
// The sides of a texture are a multiple of this: one that grows a little each frame is not another each time.
const SIDE = 64;
// The frames a texture waits for another use.
const PATIENCE = 30;
const CLEAR_COLOR = { r: 0, g: 0, b: 0, a: 0 };
// WEIGHTS: a deviation, and the thirteen numbers of its blur.
const WEIGHTS = 64, KNOWN_WEIGHTS = 16;

class Drawn {
  picture: QuadPicture;
  width: number;
  height: number;
  busy = true;
  idle = 0;
  constructor(picture: QuadPicture, width: number, height: number) { this.picture = picture; this.width = width; this.height = height; }
}
// What is left of a patch. BY: how many times smaller than on the screen it is.
class Made {
  key = 0;
  drawn: Drawn | null = null;
  by = 1;
}
// Any change of one word gives another number.
function keyWith(key: number, word: number): number {
  let x = key ^ word;
  x ^= x << 13;
  x ^= x >>> 17;
  return x ^ (x << 5);
}
function keyWithAll(key: number, address: number, bytes: number): number {
  let out = key;
  for (let i = 0; i < bytes; i += 4) out = keyWith(out, mem.readI32(address, i));
  return out;
}
const sideOf = (pixels: number, by: number): number => Math.max(1, Math.ceil(pixels / by));

export class QuadFilters {
  renderer: QuadRenderer;
  module: GPUShaderModule;
  pipelines: (GPURenderPipeline | null)[] = PROGRAMS.map(() => null);
  // Where the screen is in the texture of each patch.
  regions: GPUBuffer;
  regionGroups: GPUBindGroup[] = [];
  seen: GPUBuffer;
  passes: GPUBuffer;
  regionRoom: ptr;
  seenRoom: ptr;
  passRoom: ptr;
  weights: ptr;
  weightsNext = 0;
  passCount = 0;
  pool: Drawn[] = [];
  made: Made[] = [];
  page: GPUColor = CLEAR_COLOR;
  // How many patches were made again in this frame.
  remade = 0;

  constructor(renderer: QuadRenderer) {
    const device = renderer.device;
    this.renderer = renderer;
    this.module = device.createShaderModule({ code: FILTER_WGSL, label: "ui-filter" });
    this.regions = device.createBuffer({ size: REGION * PATCHES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.seen = device.createBuffer({ size: SEEN * PATCHES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.passes = device.createBuffer({ size: PASS * PASSES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.regionRoom = arenaAllocate(REGION * PATCHES);
    this.seenRoom = arenaAllocate(SEEN * PATCHES);
    this.passRoom = arenaAllocate(PASS * PASSES);
    this.weights = arenaAllocate(WEIGHTS * KNOWN_WEIGHTS);
  }

  private pipeline(program: number): GPURenderPipeline {
    const made = this.pipelines[program];
    if (made) return made;
    const { module, renderer } = this, quad = program <= TINTED, attributes: GPUVertexAttribute[] = quad ? [
      { format: "float32x4", offset: 0, shaderLocation: 0 },
      { format: "uint16x4", offset: 16, shaderLocation: 1 },
      { format: "unorm8x4", offset: 24, shaderLocation: 2 },
      { format: "unorm8x4", offset: 28, shaderLocation: 3 },
      { format: "uint8x4", offset: 32, shaderLocation: 4 },
      { format: "uint32", offset: 36, shaderLocation: 5 },
      { format: "sint16x4", offset: 28, shaderLocation: 6 },
      { format: "float32x4", offset: S_PART, shaderLocation: 7 },
      { format: "float32x4", offset: S_BOUNDS, shaderLocation: 8 },
      { format: "float32x4", offset: S_ROWS, shaderLocation: 9 },
      { format: "float32x4", offset: S_ROWS + 16, shaderLocation: 10 },
      { format: "float32x4", offset: S_ROWS + 32, shaderLocation: 11 },
      { format: "float32", offset: S_LESS, shaderLocation: 12 },
    ] : [0, 1, 2, 3, 4, 5].map((i): GPUVertexAttribute => ({ format: "float32x4", offset: i * 16, shaderLocation: i }));
    const created = renderer.device.createRenderPipeline({
      layout: renderer.pipelineLayout,
      vertex: { module, entryPoint: quad ? "vs_seen" : "vs_pass", buffers: [{ arrayStride: quad ? SEEN : PASS, stepMode: "instance", attributes }] },
      fragment: {
        module,
        entryPoint: PROGRAMS[program]!,
        targets: [{
          format: renderer.format,
          blend: quad || program === OVER ? {
            color: { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" },
          } : undefined,
        }],
      },
      primitive: { topology: "triangle-strip" },
      label: "ui-filter",
    });
    this.pipelines[program] = created;
    return created;
  }
  // As `QuadRenderer.warm`.
  warm(): boolean {
    let missing = -1;
    for (let i = 0; i < PROGRAMS.length; i++) {
      if (this.pipelines[i]) continue;
      if (missing >= 0) return true;
      missing = i;
      this.pipeline(i);
    }
    return false;
  }

  start(frame: QuadFrame, page: GPUColor): void {
    this.page = page;
    this.passCount = 0;
    this.remade = 0;
    while (this.made.length < frame.patchCount) this.made.push(new Made());
    for (let i = frame.patchCount; i < this.made.length; i++) this.forget(this.made[i]!);
    for (let i = this.pool.length - 1; i >= 0; i--) {
      const one = this.pool[i]!;
      if (one.busy) { one.idle = 0; continue; }
      one.idle += 1;
      if (one.idle <= PATIENCE) continue;
      one.picture.texture.destroy();
      this.pool.splice(i, 1);
    }
  }
  // No filter on the screen: no texture for them.
  rest(): void {
    if (this.pool.length === 0) return;
    for (const one of this.made) this.forget(one);
    for (const one of this.pool) one.picture.texture.destroy();
    this.pool = [];
  }
  private forget(one: Made): void {
    if (one.drawn !== null) one.drawn.busy = false;
    one.drawn = null;
  }
  // A texture at least this large, and not much larger.
  private take(width: number, height: number): Drawn {
    const across = Math.ceil(width / SIDE) * SIDE, down = Math.ceil(height / SIDE) * SIDE;
    let best: Drawn | null = null;
    for (const one of this.pool) {
      if (one.busy || one.width < across || one.height < down || one.width * one.height * 2 > across * down * 3) continue;
      if (best === null || one.width * one.height < best.width * best.height) best = one;
    }
    if (best !== null) { best.busy = true; best.idle = 0; return best; }
    const { renderer } = this, texture = renderer.device.createTexture({ size: { width: across, height: down }, format: renderer.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    const made = new Drawn(renderer.pictureOf(0, texture), across, down);
    this.pool.push(made);
    return made;
  }

  // All that the picture of a patch is made of: its place and steps, and the quads of its group that touch it, with their clips and pictures.
  private keyOf(frame: QuadFrame, patch: number, first: number, end: number): number {
    const l = mem.readI32(patch, PT_BOX), t = mem.readI32(patch, PT_BOX + 4), r = l + mem.readI32(patch, PT_BOX + 8), b = t + mem.readI32(patch, PT_BOX + 12);
    let key = keyWithAll(keyWith(keyWith(keyWith(1, frame.gradientTurn), frame.sheetTurn), this.renderer.imageTurn), patch, PT_STEPS + mem.readI32(patch, PT_COUNT) * STEP_BYTES), space = -1;
    if (mem.readI32(patch, PT_PAGE) !== 0) key = keyWith(keyWith(keyWith(key, Math.round(this.page.r * 255)), Math.round(this.page.g * 255)), Math.round(this.page.b * 255));
    for (let i = first; i < end; i++) {
      const quad = frame.quads + i * QUAD_INSTANCE_BYTES, bits = mem.readI32(quad, 36), at = frame.spaces + (bits >>> 16) * SPACE_BYTES, matrix = mem.readF32(at, 48);
      // What is out of the patch may change. A shadow is larger than its quad, and a transform takes it to another place.
      if (matrix === 0 && (bits & 15) !== 5
        && (mem.readF32(quad, 0) >= r || mem.readF32(quad, 4) >= b || mem.readF32(quad, 0) - mem.readF32(quad, 8) * -1 <= l || mem.readF32(quad, 4) - mem.readF32(quad, 12) * -1 <= t)) continue;
      key = keyWith(keyWithAll(key, quad, 36), bits & 0xffff);
      if (bits >>> 16 !== space) {
        space = bits >>> 16;
        key = keyWithAll(key, at, SPACE_BYTES);
        if (matrix > 0) key = keyWithAll(key, frame.matrices + matrix * MATRIX_BYTES, MATRIX_BYTES);
      }
      if ((bits & 15) === 10) key = keyWith(key, this.made[mem.readI32(quad, 32)]!.key);
    }
    for (let i = 0; i < frame.cutCount; i++) {
      const at = frame.cuts + i * CUT_BYTES, quad = mem.readI32(at, 0), image = mem.readI32(at, 4), tint = mem.readI32(at, 8);
      if (quad < first || quad >= end || (image <= 0 && image !== TINT_CUT)) continue;
      key = keyWith(key, image);
      if (tint > 0) key = keyWithAll(key, frame.patches + (tint - 1) * PATCH + PT_STEPS, STEP_BYTES);
    }
    return key;
  }

  // Makes the picture of a patch, from the quads of its group.
  make(encoder: GPUCommandEncoder, frame: QuadFrame, sheet: QuadPicture, index: number, first: number, end: number): void {
    const patch = frame.patches + index * PATCH, one = this.made[index]!, key = this.keyOf(frame, patch, first, end), count = mem.readI32(patch, PT_COUNT);
    if (one.drawn !== null && one.key === key) return;
    this.forget(one);
    this.remade += 1;
    const left = mem.readI32(patch, PT_BOX), top = mem.readI32(patch, PT_BOX + 4), width = mem.readI32(patch, PT_BOX + 8), height = mem.readI32(patch, PT_BOX + 12);
    const mirror = mem.readI32(patch, PT_KIND) === PATCH_BEHIND;
    one.key = key;
    one.by = 1;
    let drawn = this.take(width, height);
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: drawn.picture.view, clearValue: mem.readI32(patch, PT_PAGE) !== 0 ? this.page : CLEAR_COLOR, loadOp: "clear", storeOp: "store" }] });
    pass.setViewport(-left, -top, frame.width, frame.height, 0, 1);
    pass.setScissorRect(0, 0, width, height);
    pass.setBindGroup(0, this.regionGroup(index));
    pass.setVertexBuffer(0, this.renderer.quads);
    this.renderer.passes += 1;
    this.renderer.record(pass, frame, sheet, first, end);
    pass.end();
    for (let i = 0; i < count && this.passCount + PASSES_OF_STEP <= PASSES; i++) {
      const step = patch + PT_STEPS + i * STEP_BYTES, kind = mem.readI32(step, P_KIND);
      if (kind === STEP_MATRIX) {
        // The last one is done by the program that puts it on the screen.
        if (i === count - 1) continue;
        const from = drawn, across = sideOf(width, one.by), down = sideOf(height, one.by), at = this.span(from, across, down, 1, width / one.by, height / one.by);
        drawn = this.take(across, down);
        writeRows(at, 32, step);
        mem.writeF32(at, 80, mem.readF32(step, P_ALPHA));
        this.through(encoder, RECOLOR, from, drawn, across, down);
        from.busy = false;
        continue;
      }
      if (kind === STEP_BLUR) { drawn = this.blurred(encoder, one, drawn, true, width, height, mem.readF32(step, P_BLUR), mirror); continue; }
      // The shadow first, and what makes it over it.
      const by = one.by, shade = this.blurred(encoder, one, drawn, false, width, height, mem.readF32(step, P_BLUR), mirror), across = sideOf(width, by), down = sideOf(height, by);
      const to = this.take(across, down), alpha = mem.readU8(step, P_COLOR + 3), at = this.span(shade, across, down, by / one.by, width / one.by, height / one.by);
      mem.writeF32(at, 24, mem.readF32(step, P_DX) / one.by);
      mem.writeF32(at, 28, mem.readF32(step, P_DY) / one.by);
      for (let k = 0; k < 4; k++) mem.writeF32(at, 32 + k * 4, k === 3 ? alpha / 255 : mem.readU8(step, P_COLOR + k) * alpha / 65025);
      const both = this.through(encoder, CAST, shade, to, across, down, false);
      this.span(drawn, across, down, 1, width / by, height / by);
      this.draw(both, OVER, drawn);
      both.end();
      shade.busy = false;
      drawn.busy = false;
      drawn = to;
      one.by = by;
    }
    one.drawn = drawn;
  }
  // The picture of FROM through a gaussian of DEVIATION pixels of the screen: ONE says how much smaller it is then. ENDS: nothing else needs FROM.
  private blurred(encoder: GPUCommandEncoder, one: Made, from: Drawn, ends: boolean, width: number, height: number, deviation: number, mirror: boolean): Drawn {
    let now = from, by = one.by, smaller = 1;
    if (deviation / by < 0.05) return from;
    while (deviation / (by * smaller) >= 4) smaller *= 2;
    for (let left = smaller; left > 1;) {
      const step = left >= 4 ? 4 : 2, across = sideOf(width, by * step), down = sideOf(height, by * step), at = this.span(now, across, down, step, width / by, height / by), to = this.take(across, down);
      mem.writeF32(at, 32, step === 4 ? 1 : 0);
      mem.writeF32(at, 36, step === 4 ? 1 : 0);
      this.through(encoder, REDUCE, now, to, across, down);
      if (now !== from || ends) now.busy = false;
      now = to;
      by *= step;
      left /= step;
    }
    // What the average, and the way back to a larger picture, blur by themselves.
    const across = sideOf(width, by), down = sideOf(height, by), own = deviation / one.by, less = smaller === 1 ? 0 : (smaller * smaller - 1) / 12 + smaller * smaller / 6;
    const known = this.weightsOf(Math.sqrt(Math.max(own * own - less, 0)) / smaller);
    for (let way = 0; way < 2; way++) {
      const at = this.span(now, across, down, 1, width / by, height / by), to = this.take(across, down);
      mem.copy(at + 32, known + 4, 48);
      mem.writeF32(at, 80 + way * 4, 1);
      mem.writeF32(at, 88, mem.readF32(known, 52));
      this.through(encoder, mirror ? MIRROR : BLUR, now, to, across, down);
      if (now !== from || ends) now.busy = false;
      now = to;
    }
    one.by = by;
    return now;
  }
  // Six pairs of a distance and a weight, each of two texels at once, and the weight of the middle.
  private weightsOf(deviation: number): number {
    const all = mem.addr(this.weights);
    for (let i = 0; i < KNOWN_WEIGHTS; i++) if (mem.readI32(all, i * WEIGHTS + 56) === 1 && Math.abs(mem.readF32(all, i * WEIGHTS) - deviation) < 0.0005) return all + i * WEIGHTS;
    const at = all + this.weightsNext * WEIGHTS, twice = 2 * Math.max(deviation * deviation, 0.0001);
    this.weightsNext = (this.weightsNext + 1) % KNOWN_WEIGHTS;
    let sum = 1;
    for (let i = 1; i <= 12; i++) sum += 2 * Math.exp(-i * i / twice);
    for (let i = 0; i < 6; i++) {
      const near = Math.exp(-((i * 2 + 1) ** 2) / twice), far = Math.exp(-((i * 2 + 2) ** 2) / twice);
      mem.writeF32(at, 4 + i * 8, i * 2 + 1 + (near > 0 ? far / (near + far) : 0));
      mem.writeF32(at, 8 + i * 8, (near + far) / sum);
    }
    mem.writeF32(at, 0, deviation);
    mem.writeF32(at, 52, 1 / sum);
    mem.writeI32(at, 56, 1);
    return at;
  }
  // The next pass: ACROSS by DOWN texels are written, each from BY of FROM, whose picture is WIDTH by HEIGHT.
  private span(from: Drawn, across: number, down: number, by: number, width: number, height: number): number {
    const at = mem.addr(this.passRoom) + this.passCount * PASS;
    this.passCount += 1;
    mem.fill(at, 0, PASS);
    mem.writeF32(at, 0, across * by);
    mem.writeF32(at, 4, down * by);
    mem.writeF32(at, 8, 1 / from.width);
    mem.writeF32(at, 12, 1 / from.height);
    mem.writeF32(at, 16, width);
    mem.writeF32(at, 20, height);
    return at;
  }
  private through(encoder: GPUCommandEncoder, program: number, from: Drawn, to: Drawn, across: number, down: number, whole = true): GPURenderPassEncoder {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: to.picture.view, clearValue: CLEAR_COLOR, loadOp: "clear", storeOp: "store" }] });
    pass.setViewport(0, 0, across, down, 0, 1);
    pass.setScissorRect(0, 0, across, down);
    pass.setBindGroup(0, this.renderer.layerTables);
    pass.setVertexBuffer(0, this.passes);
    this.renderer.passes += 1;
    this.draw(pass, program, from);
    if (whole) pass.end();
    return pass;
  }
  private draw(pass: GPURenderPassEncoder, program: number, from: Drawn): void {
    pass.setPipeline(this.pipeline(program));
    pass.setBindGroup(1, from.picture.group);
    pass.draw(4, 1, 0, this.passCount - 1);
    this.renderer.draws += 1;
  }
  private regionGroup(index: number): GPUBindGroup {
    const { renderer } = this;
    while (this.regionGroups.length <= index) {
      this.regionGroups.push(renderer.device.createBindGroup({
        layout: renderer.tableLayout,
        entries: [
          { binding: 0, resource: bufferBinding(this.regions, this.regionGroups.length * REGION, GLOBAL_BYTES) },
          { binding: 1, resource: bufferBinding(renderer.spaces) },
          { binding: 2, resource: bufferBinding(renderer.matrices) },
          { binding: 3, resource: bufferBinding(renderer.gradients) },
        ],
      }));
    }
    return this.regionGroups[index]!;
  }

  // Draws the quad of a CUT if it has to do with a filter. PICTURE: the image, when it is one.
  place(pass: GPURenderPassEncoder, frame: QuadFrame, cut: number, quad: number, picture: QuadPicture): boolean {
    const image = mem.readI32(cut, 4), third = mem.readI32(cut, 8), tinted = image === TINT_CUT || image > 0;
    const index = (tinted ? third : image === -1 || image === BEHIND_CUT ? mem.readI32(frame.groups, third * GROUP_BYTES + G_PATCH) : 0) - 1;
    if (index < 0) return false;
    const patch = frame.patches + index * PATCH, one = this.made[index]!, at = mem.addr(this.seenRoom) + index * SEEN, count = mem.readI32(patch, PT_COUNT), last = patch + PT_STEPS + (count - 1) * STEP_BYTES;
    mem.copy(at, frame.quads + quad * QUAD_INSTANCE_BYTES, QUAD_INSTANCE_BYTES);
    if (count > 0 && mem.readI32(last, P_KIND) === STEP_MATRIX) {
      writeRows(at, S_ROWS, last);
      mem.writeF32(at, S_LESS, mem.readF32(last, P_ALPHA));
    } else {
      mem.fill(at + S_ROWS, 0, 48);
      for (let k = 0; k < 3; k++) mem.writeF32(at, S_ROWS + k * 20, 1);
      mem.writeF32(at, S_LESS, 1);
    }
    let from = picture;
    if (!tinted) {
      const drawn = one.drawn;
      if (drawn === null) return true;
      from = drawn.picture;
      mem.writeF32(at, S_PART, mem.readI32(patch, PT_BOX));
      mem.writeF32(at, S_PART + 4, mem.readI32(patch, PT_BOX + 4));
      mem.writeF32(at, S_PART + 8, 1 / (one.by * drawn.width));
      mem.writeF32(at, S_PART + 12, 1 / (one.by * drawn.height));
      mem.writeF32(at, S_BOUNDS, 0.5 / drawn.width);
      mem.writeF32(at, S_BOUNDS + 4, 0.5 / drawn.height);
      mem.writeF32(at, S_BOUNDS + 8, (sideOf(mem.readI32(patch, PT_BOX + 8), one.by) - 0.5) / drawn.width);
      mem.writeF32(at, S_BOUNDS + 12, (sideOf(mem.readI32(patch, PT_BOX + 12), one.by) - 0.5) / drawn.height);
    }
    pass.setPipeline(this.pipeline(tinted ? TINTED : PATCHED));
    pass.setBindGroup(1, from.group);
    pass.setVertexBuffer(0, this.seen);
    pass.draw(4, 1, 0, index);
    this.renderer.draws += 1;
    return true;
  }
  // What the commands of the frame read.
  send(frame: QuadFrame): void {
    const { renderer } = this, room = mem.addr(this.regionRoom);
    for (let i = 0; i < frame.patchCount; i++) {
      const at = room + i * REGION, patch = frame.patches + i * PATCH;
      mem.writeF32(at, 0, frame.width);
      mem.writeF32(at, 4, frame.height);
      mem.writeF32(at, 8, 1 / frame.sheetWidth);
      mem.writeF32(at, 12, 1 / frame.sheetHeight);
      mem.writeF32(at, 16, -mem.readI32(patch, PT_BOX));
      mem.writeF32(at, 20, -mem.readI32(patch, PT_BOX + 4));
      mem.writeF32(at, 24, 1 / frame.sheetWidth);
      mem.writeF32(at, 28, 1 / Math.max(frame.colorHeight, 1));
    }
    renderer.write(this.regions, room, frame.patchCount * REGION);
    renderer.write(this.seen, mem.addr(this.seenRoom), frame.patchCount * SEEN);
    renderer.write(this.passes, mem.addr(this.passRoom), this.passCount * PASS);
  }
}
// The matrix of a step as three times four numbers: the last of each is added.
function writeRows(to: number, offset: number, step: number): void {
  for (let k = 0; k < 3; k++) {
    mem.copy(to + offset + k * 16, step + P_NUMBERS + k * 12, 12);
    mem.writeF32(to, offset + k * 16 + 12, mem.readF32(step, P_MORE + k * 4));
  }
}
