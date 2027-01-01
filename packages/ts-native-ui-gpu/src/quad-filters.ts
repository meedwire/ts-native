// The filters of a frame: each patch the painter left (`box-tree/paint.ts`) is painted in a texture of its own, goes through its steps and is put
// on the screen by the quad that has it. Nothing of this exists before the first frame with a filter, and one without gives the textures back.
// A patch that looks as one of the last frame keeps its picture, wherever on the screen it is now: what scrolls is not made again. A large blur
// is made on a picture that is 2, 4, 8... times smaller: it always takes the same thirteen reads each way
// (documentation/reference/UI_FILTERS_DECISION.md has what that costs and how far it is from the exact one).
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { GPUBufferUsage, GPUTextureUsage, bufferBinding } from "@meedwire/native-webgpu";
import type { GPUBindGroup, GPUBuffer, GPUColor, GPUCommandEncoder, GPURenderPassEncoder, GPURenderPipeline, GPUShaderModule, GPUVertexAttribute } from "@meedwire/native-webgpu";
import { P_ALPHA, P_BLUR, P_COLOR, P_DX, P_DY, P_KIND, P_MORE, P_NUMBERS, STEP_BYTES, STEP_BLUR, STEP_MATRIX } from "@meedwire/ts-native-ui-engine/box-tree/filters";
import {
  BEHIND_CUT, G_PATCH, M_CLIP, PATCH, PATCHES, PATCH_BEHIND, PT_BOX, PT_COUNT, PT_KIND, PT_PAGE, PT_STEPS, Q_BITS, Q_EDGES, Q_GROUP, Q_LINE, Q_PATCH, Q_RECT, Q_SHADOW, Q_SHAPE, S_CORNERS, S_MATRIX, S_ROUND,
  S_ROUND_MOVED, TINT_CUT,
} from "@meedwire/ts-native-ui-engine/box-tree/paint";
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
// What is left of a patch. BY: how many times smaller than on the screen it is. KEY and OTHER say what it is made of.
class Made {
  key = 0;
  other = 0;
  drawn: Drawn | null = null;
  by = 1;
}
// Two numbers of 32 bits, each made in its own way of all the words it got: any change of one word gives another of both.
let keyFirst = 0, keySecond = 0;
const keyWord = mem.addr(arenaAllocate(4));
// Those of each patch of the frame, and where the tables of the frame are. All this is done with numbers alone: it runs in every frame with a filter.
const keyTable = mem.addr(arenaAllocate(PATCHES * 8));
let keyQuads = 0, keySpaces = 0, keyMatrices = 0, keyGroups = 0, keyPatches = 0, keyCuts = 0, keyCutCount = 0;
function keyAdd(value: number): void {
  let x = keyFirst ^ value;
  x ^= x << 13;
  x ^= x >>> 17;
  keyFirst = x ^ (x << 5);
  let y = (keySecond + value) | 0;
  y ^= y << 5;
  y ^= y >>> 9;
  keySecond = y ^ (y << 7);
}
function keyAddAll(address: number, bytes: number): void { for (let i = 0; i < bytes; i += 4) keyAdd(mem.readI32(address, i)); }
function keyAddNumber(value: number): void { mem.writeF32(keyWord, 0, value); keyAdd(mem.readI32(keyWord, 0)); }
// Where a side is from the start of a patch of SIZE pixels. All that are further than MORE from it are one: nothing of them is seen.
function keyAddSide(value: number, from: number, size: number, more: number): void { keyAddNumber(Math.min(Math.max(value - from, -more), size + more)); }
// Whether anything of a quad without a transform is in a part of the screen: a shadow is larger than its box.
function quadTouches(quad: number, l: number, t: number, r: number, b: number): boolean {
  let left = mem.readF32(quad, 0), top = mem.readF32(quad, 4), right = left + mem.readF32(quad, 8), bottom = top + mem.readF32(quad, 12);
  if ((mem.readI32(quad, Q_BITS) & 255) === Q_SHADOW) {
    const dx = mem.readI16(quad, Q_LINE) / 8, dy = mem.readI16(quad, Q_LINE + 2) / 8, grow = mem.readI16(quad, Q_LINE + 4) / 8 + Math.max(mem.readI16(quad, Q_LINE + 6) / 8, 0) + 3;
    left += dx - grow; right += dx + grow; top += dy - grow; bottom += dy + grow;
  }
  return left < r && top < b && right > l && bottom > t;
}
// The clip of a space, for a patch at L and T of WIDTH by HEIGHT. With a transform, its quads are in px that are not those of the screen.
function keyAddSpace(at: number, l: number, t: number, width: number, height: number): void {
  const matrix = mem.readF32(at, S_MATRIX), rounded = mem.readF32(at, S_ROUND + 8) > mem.readF32(at, S_ROUND), moved = mem.readF32(at, S_ROUND_MOVED) !== 0;
  keyAdd(matrix === 0 ? 0 : 1);
  keyAdd(rounded ? moved ? 2 : 1 : 0);
  if (matrix === 0) for (let i = 0; i < 16; i += 8) { keyAddSide(mem.readF32(at, i), l, width, 2); keyAddSide(mem.readF32(at, i + 4), t, height, 2); }
  else {
    const m = keyMatrices + matrix * MATRIX_BYTES;
    keyAddAll(at, 16);
    keyAddAll(m, 16);
    keyAddNumber(mem.readF32(m, 16) - l);
    keyAddNumber(mem.readF32(m, 20) - t);
    keyAdd(mem.readI32(m, 24));
    for (let i = M_CLIP; i < M_CLIP + 16; i += 8) { keyAddSide(mem.readF32(m, i), l, width, 2); keyAddSide(mem.readF32(m, i + 4), t, height, 2); }
  }
  if (!rounded) return;
  keyAddAll(at + S_CORNERS, 16);
  if (matrix !== 0 && moved) { keyAddAll(at + S_ROUND, 16); return; }
  // Far enough, no pixel of the patch is near a corner.
  const more = 2 + Math.max(Math.max(mem.readF32(at, S_CORNERS), mem.readF32(at, S_CORNERS + 4)), Math.max(mem.readF32(at, S_CORNERS + 8), mem.readF32(at, S_CORNERS + 12)));
  for (let i = S_ROUND; i < S_ROUND + 16; i += 8) { keyAddSide(mem.readF32(at, i), l, width, more); keyAddSide(mem.readF32(at, i + 4), t, height, more); }
}
// All that the picture of a patch is made of, besides what `start` adds: its size and steps, and the quads of its group, from FIRST to END, that touch it, with
// their clips and pictures. Where they are is said from the start of the patch.
function keyAddPatch(index: number, first: number, end: number): void {
  const patch = keyPatches + index * PATCH, l = mem.readI32(patch, PT_BOX), t = mem.readI32(patch, PT_BOX + 4), width = mem.readI32(patch, PT_BOX + 8), height = mem.readI32(patch, PT_BOX + 12), r = l + width, b = t + height;
  keyAdd(width);
  keyAdd(height);
  keyAddAll(patch, PT_BOX);
  keyAddAll(patch + PT_STEPS, mem.readI32(patch, PT_COUNT) * STEP_BYTES);
  let space = -1;
  for (let i = first; i < end; i++) {
    const quad = keyQuads + i * QUAD_INSTANCE_BYTES, bits = mem.readI32(quad, Q_BITS), kind = bits & 15, at = keySpaces + (bits >>> 16) * SPACE_BYTES, still = mem.readF32(at, S_MATRIX) === 0;
    // What is out of the patch may change. A transform takes it to another place.
    if (still && !quadTouches(quad, l, t, r, b)) continue;
    keyAdd(bits & 0xffff);
    if (!still) keyAddAll(quad, Q_SHAPE);
    else if (kind === Q_RECT) {
      const x = mem.readF32(quad, 0), y = mem.readF32(quad, 4);
      keyAddSide(x, l, width, 2);
      keyAddSide(y, t, height, 2);
      keyAddSide(x + mem.readF32(quad, 8), l, width, 2);
      keyAddSide(y + mem.readF32(quad, 12), t, height, 2);
    } else {
      keyAddNumber(mem.readF32(quad, 0) - l);
      keyAddNumber(mem.readF32(quad, 4) - t);
      keyAddAll(quad + 8, 8);
    }
    keyAddAll(quad + Q_SHAPE, Q_LINE - Q_SHAPE);
    // The numbers of groups and patches are of the whole screen: of a group, how much of what is before it it has; of a patch, its own key.
    if (kind === Q_GROUP) keyAdd(i - mem.readI32(keyGroups, mem.readI32(quad, Q_LINE) * GROUP_BYTES));
    else if (kind === Q_PATCH) {
      const inner = mem.readI32(quad, Q_EDGES), box = keyPatches + inner * PATCH + PT_BOX;
      keyAddAll(keyTable + inner * 8, 8);
      keyAdd(mem.readI32(box, 0) - l);
      keyAdd(mem.readI32(box, 4) - t);
    } else keyAddAll(quad + Q_LINE, Q_BITS - Q_LINE);
    if (bits >>> 16 === space) continue;
    space = bits >>> 16;
    keyAddSpace(at, l, t, width, height);
  }
  for (let i = 0; i < keyCutCount; i++) {
    const at = keyCuts + i * CUT_BYTES, cut = mem.readI32(at, 0), image = mem.readI32(at, 4), tint = mem.readI32(at, 8), quad = keyQuads + cut * QUAD_INSTANCE_BYTES;
    if (cut < first || cut >= end || (image <= 0 && image !== TINT_CUT)) continue;
    if (mem.readF32(keySpaces + (mem.readI32(quad, Q_BITS) >>> 16) * SPACE_BYTES, S_MATRIX) === 0 && !quadTouches(quad, l, t, r, b)) continue;
    keyAdd(image);
    if (tint > 0) keyAddAll(keyPatches + (tint - 1) * PATCH + PT_STEPS, STEP_BYTES);
  }
  mem.writeI32(keyTable, index * 8, keyFirst);
  mem.writeI32(keyTable, index * 8 + 4, keySecond);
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
  last: Made[] = [];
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
    const last = this.made;
    this.made = this.last;
    this.last = last;
    while (this.made.length < frame.patchCount) this.made.push(new Made());
    // By `mem.addr`: a field of the name of one that holds an address of C is no number for the numeric lane of the compiler, and the whole key would leave it.
    keyQuads = mem.addr(frame.quads);
    keySpaces = mem.addr(frame.spaces);
    keyMatrices = mem.addr(frame.matrices);
    keyGroups = mem.addr(frame.groups);
    keyPatches = mem.addr(frame.patches);
    keyCuts = mem.addr(frame.cuts);
    keyCutCount = frame.cutCount;
    // What a patch has of another is made before it.
    for (let layer = 0; layer < frame.layerCount; layer++) for (let g = 0; g < frame.groupCount; g++) {
      const group = frame.groups + g * GROUP_BYTES, index = mem.readI32(group, G_PATCH) - 1;
      if (mem.readI32(group, 8) !== layer || index < 0) continue;
      const one = this.made[index]!;
      keyFirst = 1;
      keySecond = 1;
      keyAdd(frame.gradientTurn);
      keyAdd(frame.sheetTurn);
      keyAdd(this.renderer.imageTurn);
      if (mem.readI32(frame.patches + index * PATCH, PT_PAGE) !== 0) { keyAdd(Math.round(page.r * 255)); keyAdd(Math.round(page.g * 255)); keyAdd(Math.round(page.b * 255)); }
      keyAddPatch(index, mem.readI32(group, 0), mem.readI32(group, 4));
      one.key = keyFirst;
      one.other = keySecond;
      for (const old of last) {
        if (old.drawn === null || old.key !== one.key || old.other !== one.other) continue;
        one.drawn = old.drawn;
        one.by = old.by;
        old.drawn = null;
        break;
      }
    }
    for (const old of last) this.forget(old);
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

  // Makes the picture of a patch, from the quads of its group.
  make(encoder: GPUCommandEncoder, frame: QuadFrame, sheet: QuadPicture, index: number, first: number, end: number): void {
    const patch = frame.patches + index * PATCH, one = this.made[index]!, count = mem.readI32(patch, PT_COUNT);
    if (one.drawn !== null) return;
    this.remade += 1;
    const left = mem.readI32(patch, PT_BOX), top = mem.readI32(patch, PT_BOX + 4), width = mem.readI32(patch, PT_BOX + 8), height = mem.readI32(patch, PT_BOX + 12);
    const mirror = mem.readI32(patch, PT_KIND) === PATCH_BEHIND;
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
