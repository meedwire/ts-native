// Draws the quads of a frame. It keeps no copy of anything on the screen: the painter leaves the instances and their tables in raw
// memory, and this takes them to the GPU as they are. One draw for each run of quads of the same program and picture.
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { GPUBufferUsage, GPUShaderStage, GPUTextureUsage, bufferBinding } from "@meedwire/native-webgpu";
import type {
  GPUBindGroup, GPUBindGroupLayout, GPUBuffer, GPUColor, GPUCommandEncoder, GPUDevice, GPUPipelineLayout, GPURenderPassEncoder, GPURenderPipeline, GPUSampler, GPUShaderModule, GPUTexture, GPUTextureFormat, GPUTextureView,
} from "@meedwire/native-webgpu";
import { BEHIND_CUT, G_PATCH, HOLE_CUT, TINT_CUT } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { COLOR_SOURCE } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { sheetTexels, texelStride } from "@meedwire/ts-native-ui-engine/box-tree/sheet-texels";
import { arenaAllocate } from "./arena.ts";
import { QuadFilters } from "./quad-filters.ts";
import { COPY_BYTES, CUT_BYTES, GLOBAL_BYTES, GRADIENT_BYTES, GRADIENT_ROOM, GROUP_BYTES, MATRIX_BYTES, MATRIX_ROOM, QUAD_INSTANCE_BYTES, SPACE_BYTES, SPACE_ROOM } from "./quad-frame.ts";
import type { QuadFrame, QuadPicture } from "./quad-frame.ts";
import { QUAD_WGSL } from "./quad-shader.ts";

const PLAIN_PICTURE = 0, GLYPHS = 1, BOXES = 2, SHAPES = 3, OPAQUE = 4, LAYER = 5, SHADOW = 6, PICTURE = 7, GRADIENT = 8, FADE = 9, EDGE = 10, PHOTO = 11;
// It takes away what is below it, as much as it covers.
const HOLES = 12;
const PROGRAMS = ["fs_plain", "fs_glyph", "fs_box", "fs_main", "fs_plain", "fs_layer", "fs_shadow", "fs_picture", "fs_gradient", "fs_fade", "fs_main", "fs_picture", "fs_main"];
// A letter in color, whole or with a clip: the programs of a layer and of any shape, with the sheet of the colors for a picture.
const EMOJI = 13, CUT_EMOJI = 14;
// Less than this, in px, is not worth two draws.
const LARGE_QUAD = 16384;
// The cheapest program that draws a quad.
function quadProgram(quad: number, spaces: number, gradients: number): number {
  const bits = mem.readI32(quad, 36), kind = bits & 15;
  if (kind === 2 || kind === 7 || kind > 8 || (kind === 5 && (bits & 240) !== 0)) return kind === 11 ? emojiProgram(quad, spaces + (bits >>> 16) * SPACE_BYTES) : SHAPES;
  const space = spaces + (bits >>> 16) * SPACE_BYTES;
  if (mem.readF32(space, 48) > 0) return SHAPES;
  if (kind === 4 || kind === 6) return mem.readF32(quad, 8) * mem.readF32(quad, 12) < LARGE_QUAD ? SHAPES : kind === 6 ? PICTURE : fades(gradients + ((bits >>> 9) & 127) * GRADIENT_BYTES) ? FADE : GRADIENT;
  if (mem.readF32(space, 24) > mem.readF32(space, 16)) {
    if (kind === 5) return shadowClear(quad, space) ? SHADOW : EDGE;
    if (!clearOfCorners(quad, space, 0, 0, 0)) return SHAPES;
  }
  if (kind > 3) return kind === 8 ? LAYER : SHADOW;
  return kind === 0 ? (mem.readU8(quad, 27) === 255 ? OPAQUE : PLAIN_PICTURE) : kind === 3 ? GLYPHS : usualBox(quad, bits) ? BOXES : SHAPES;
}
function emojiProgram(quad: number, space: number): number {
  if (mem.readF32(space, 48) > 0) return CUT_EMOJI;
  return mem.readF32(space, 24) > mem.readF32(space, 16) && !clearOfCorners(quad, space, 0, 0, 0) ? CUT_EMOJI : EMOJI;
}
// Two colors in a line, one after the other.
function fades(gradient: number): boolean {
  return mem.readI32(gradient, 32) === 0 && mem.readI32(gradient, 36) === 2 && mem.readI32(gradient, 40) === 0 && mem.readF32(gradient, 52) - mem.readF32(gradient, 48) > 0.001;
}
// A shadow is moved from its box, and larger: in eighths of a pixel.
function shadowClear(quad: number, space: number): boolean {
  const from = mem.readI32(quad, 28), wide = mem.readI32(quad, 32), spread = wide >> 16;
  return clearOfCorners(quad, space, (from << 16) >> 19, from >> 19, (((spread > 0 ? spread : 0) + ((wide << 16) >> 16)) >> 3) + 4);
}
// Whether a clip with round corners does to a quad what one without them would. In whole pixels, outwards: this is asked of every quad of
// every frame, and a number with a fraction that is kept in a variable is an object, as is the sum of two reads (hence the minus).
// Only what is inside the clip itself counts. X and Y: how far the quad is moved, and GROW how much larger it is.
function clearOfCorners(quad: number, space: number, x: number, y: number, grow: number): boolean {
  const l = Math.max(Math.floor(mem.readF32(quad, 0)) + x - grow, Math.floor(mem.readF32(space, 0))), t = Math.max(Math.floor(mem.readF32(quad, 4)) + y - grow, Math.floor(mem.readF32(space, 4)));
  const r = Math.min(Math.ceil(mem.readF32(quad, 0) - mem.readF32(quad, 8) * -1) + x + grow, Math.ceil(mem.readF32(space, 8))), b = Math.min(Math.ceil(mem.readF32(quad, 4) - mem.readF32(quad, 12) * -1) + y + grow, Math.ceil(mem.readF32(space, 12)));
  const cl = Math.ceil(mem.readF32(space, 16)), ct = Math.ceil(mem.readF32(space, 20)), cr = Math.floor(mem.readF32(space, 24)), cb = Math.floor(mem.readF32(space, 28));
  if (l < cl || t < ct || r > cr || b > cb) return false;
  const c0 = Math.ceil(mem.readF32(space, 32)), c1 = Math.ceil(mem.readF32(space, 36)), c2 = Math.ceil(mem.readF32(space, 40)), c3 = Math.ceil(mem.readF32(space, 44));
  return (l >= cl + c0 || t >= ct + c0) && (r <= cr - c1 || t >= ct + c1) && (r <= cr - c2 || b <= cb - c2) && (l >= cl + c3 || b <= cb - c3);
}
// What `fs_box` draws: circles for corners, none of them over the middle, and one width of border, that a corner has on both sides.
function usualBox(quad: number, bits: number): boolean {
  if ((bits & 256) !== 0) return false;
  const r0 = mem.readU16(quad, 16), r1 = mem.readU16(quad, 18), r2 = mem.readU16(quad, 20), r3 = mem.readU16(quad, 22), most = mem.readF32(quad, 8) * 8;
  if (r0 > most || r1 > most || r2 > most || r3 > most) return false;
  const top = mem.readU8(quad, 32), right = mem.readU8(quad, 33), bottom = mem.readU8(quad, 34), left = mem.readU8(quad, 35), wide = Math.max(top, right, bottom, left);
  if (wide === 0) return true;
  if ((top !== 0 && top !== wide) || (right !== 0 && right !== wide) || (bottom !== 0 && bottom !== wide) || (left !== 0 && left !== wide)) return false;
  return (r0 === 0 || (top !== 0 && left !== 0)) && (r1 === 0 || (top !== 0 && right !== 0)) && (r2 === 0 || (bottom !== 0 && right !== 0)) && (r3 === 0 || (bottom !== 0 && left !== 0));
}
function hasCore(program: number): boolean { return program === PICTURE || program === GRADIENT || program === FADE; }
// Where the quads that go with the first one end.
function sameProgram(quads: number, from: number, end: number, spaces: number, gradients: number): number {
  const program = quadProgram(quads + from * QUAD_INSTANCE_BYTES, spaces, gradients);
  let i = from + 1;
  // These take two draws, and one may be over the other.
  if (hasCore(program)) return i;
  while (i < end && quadProgram(quads + i * QUAD_INSTANCE_BYTES, spaces, gradients) === program) i += 1;
  return i;
}


export class QuadRenderer {
  device: GPUDevice;
  // By program, from the first time that one draws.
  pipelines: (GPURenderPipeline | null)[] = PROGRAMS.map(() => null);
  module: GPUShaderModule;
  pipelineLayout: GPUPipelineLayout;
  tableLayout: GPUBindGroupLayout;
  pictureLayout: GPUBindGroupLayout;
  sampler: GPUSampler;
  globals: GPUBuffer;
  // The same for the layers, where the page starts at the corner.
  layerGlobals: GPUBuffer;
  spaces: GPUBuffer;
  matrices: GPUBuffer;
  gradients: GPUBuffer;
  tables: GPUBindGroup;
  layerTables: GPUBindGroup;
  quads: GPUBuffer;
  room: number;
  format: GPUTextureFormat;
  sheet: QuadPicture | null = null;
  sheetTurn = 0;
  // The letters in color, from the first one on.
  colors: QuadPicture | null = null;
  colorHeight = 0;
  gradientTurn = -1;
  // From the first frame with a filter on.
  filters: QuadFilters | null = null;
  // How many times an image came or went.
  imageTurn = 0;
  // One picture as large as the screen for each layer that has groups.
  layers: (QuadPicture | null)[] = [];
  layerWidth = 0;
  layerHeight = 0;
  // With more than one window (`quad-windows.ts`): keeps the layers of now and brings those of another size.
  otherLayers: ((renderer: QuadRenderer, width: number, height: number) => void) | undefined = undefined;
  images: QuadPicture[] = [];
  staging: ptr;
  // Runs to draw, found from the end to the start: first quad, count, the picture.
  runs: number[] = [];
  draws = 0;
  passes = 0;
  uploadedBytes = 0;

  constructor(device: GPUDevice, format: GPUTextureFormat) {
    this.device = device;
    this.format = format;
    this.staging = arenaAllocate(4096);
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, usage = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.tableLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: { type: "uniform" } },
        { binding: 1, visibility: both, buffer: { type: "uniform" } },
        { binding: 2, visibility: both, buffer: { type: "uniform" } },
        { binding: 3, visibility: both, buffer: { type: "uniform" } },
      ],
    });
    this.pictureLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      ],
    });
    this.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.globals = device.createBuffer({ size: GLOBAL_BYTES, usage });
    this.layerGlobals = device.createBuffer({ size: GLOBAL_BYTES, usage });
    this.spaces = device.createBuffer({ size: SPACE_BYTES * SPACE_ROOM, usage });
    this.matrices = device.createBuffer({ size: MATRIX_BYTES * MATRIX_ROOM, usage });
    this.gradients = device.createBuffer({ size: GRADIENT_BYTES * GRADIENT_ROOM, usage });
    const tablesWith = (globals: GPUBuffer): GPUBindGroup => device.createBindGroup({
      layout: this.tableLayout,
      entries: [
        { binding: 0, resource: bufferBinding(globals) },
        { binding: 1, resource: bufferBinding(this.spaces) },
        { binding: 2, resource: bufferBinding(this.matrices) },
        { binding: 3, resource: bufferBinding(this.gradients) },
      ],
    });
    this.tables = tablesWith(this.globals);
    this.layerTables = tablesWith(this.layerGlobals);
    this.room = 1024;
    this.quads = device.createBuffer({ size: this.room * QUAD_INSTANCE_BYTES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.module = device.createShaderModule({ code: QUAD_WGSL, label: "ui-quad" });
    this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.tableLayout, this.pictureLayout] });
  }

  private pipeline(program: number): GPURenderPipeline {
    const made = this.pipelines[program];
    if (made) return made;
    const { module, format } = this, created = this.device.createRenderPipeline({
      layout: this.pipelineLayout,
      vertex: {
        module,
        entryPoint: program === SHADOW || program === EDGE ? "vs_ring" : hasCore(program) || program === PHOTO ? "vs_core" : "vs_main",
        buffers: [
          {
            arrayStride: QUAD_INSTANCE_BYTES,
            stepMode: "instance",
            attributes: [
              { format: "float32x4", offset: 0, shaderLocation: 0 },
              { format: "uint16x4", offset: 16, shaderLocation: 1 },
              { format: "unorm8x4", offset: 24, shaderLocation: 2 },
              { format: "unorm8x4", offset: 28, shaderLocation: 3 },
              { format: "uint8x4", offset: 32, shaderLocation: 4 },
              { format: "uint32", offset: 36, shaderLocation: 5 },
              { format: "sint16x4", offset: 28, shaderLocation: 6 },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: PROGRAMS[program]!,
        targets: [
          {
            format,
            // What hides everything behind it: a GPU that draws by tiles does not even draw that.
            blend: program === OPAQUE || program === PHOTO ? undefined : {
              color: { operation: "add", srcFactor: program === HOLES ? "zero" : "one", dstFactor: "one-minus-src-alpha" },
              alpha: { operation: "add", srcFactor: program === HOLES ? "zero" : "one", dstFactor: "one-minus-src-alpha" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-strip" },
      label: "ui-quad",
    });
    this.pipelines[program] = created;
    return created;
  }
  // Makes one that no frame asked for yet, so that none has to wait for it. Returns whether there are more.
  warm(): boolean {
    let missing = -1;
    for (let i = 0; i < PROGRAMS.length; i++) {
      if (this.pipelines[i]) continue;
      if (missing >= 0) return true;
      missing = i;
      this.pipeline(i);
    }
    return this.filters !== null && this.filters.warm();
  }

  pictureOf(id: number, texture: GPUTexture): QuadPicture {
    const view = texture.createView();
    return { id, solid: false, texture, view, group: this.device.createBindGroup({ layout: this.pictureLayout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: this.sampler }] }) };
  }
  // An image of rgba8 texels, by an id of whoever paints it. SOLID: nothing shows through any of them, and it is painted without mixing.
  setImage(id: number, width: number, height: number, address: number, solid: boolean): void {
    this.dropImage(id);
    const texture = this.device.createTexture({ size: { width, height }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.device.queue.writeTextureFromPointer({ texture }, address, { bytesPerRow: width * 4 }, { width, height });
    const picture = this.pictureOf(id, texture);
    picture.solid = solid;
    this.images.push(picture);
    this.imageTurn += 1;
  }
  dropImage(id: number): void {
    for (let i = 0; i < this.images.length; i++) {
      if (this.images[i]!.id !== id) continue;
      this.images[i]!.texture.destroy();
      this.images.splice(i, 1);
      return;
    }
  }

  // Takes the glyphs painted for the first time to the sheet, each from the bitmap of its face. Each turn has textures of its own: they start
  // empty, and what the one before left between the glyphs would show at the edges of the new ones.
  private fillSheet(frame: QuadFrame): QuadPicture {
    let sheet = this.sheet;
    if (sheet === null || this.sheetTurn !== frame.sheetTurn) {
      if (sheet !== null) sheet.texture.destroy();
      sheet = this.pictureOf(0, this.device.createTexture({
        size: { width: frame.sheetWidth, height: frame.sheetHeight }, format: "r8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      }));
      this.sheet = sheet;
      this.sheetTurn = frame.sheetTurn;
      this.colorHeight = 0;
    }
    if (this.colorHeight !== frame.colorHeight) {
      if (this.colors !== null) this.colors.texture.destroy();
      this.colors = this.pictureOf(0, this.device.createTexture({
        size: { width: frame.sheetWidth, height: frame.colorHeight }, format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      }));
      this.colorHeight = frame.colorHeight;
    }
    for (let i = 0; i < frame.copyCount; i++) {
      const at = frame.copies + i * COPY_BYTES, width = mem.readI32(at, 12), height = mem.readI32(at, 16), colored = mem.readI32(at, 0) === COLOR_SOURCE, into = colored ? this.colors : sheet;
      if (width <= 0 || height <= 0 || into === null) continue;
      const from = sheetTexels(at);
      this.device.queue.writeTextureFromPointer({ texture: into.texture, origin: { x: mem.readI32(at, 20), y: mem.readI32(at, 24) } }, from, { bytesPerRow: texelStride }, { width, height });
      this.uploadedBytes += width * height * (colored ? 4 : 1);
    }
    return sheet;
  }
  private layer(index: number, width: number, height: number): QuadPicture {
    if (width !== this.layerWidth || height !== this.layerHeight) {
      if (this.otherLayers !== undefined) this.otherLayers(this, width, height);
      else {
        for (const old of this.layers) old?.texture.destroy();
        this.layers = [];
      }
      this.layerWidth = width;
      this.layerHeight = height;
    }
    while (this.layers.length <= index) this.layers.push(null);
    const known = this.layers[index];
    if (known) return known;
    const made = this.pictureOf(0, this.device.createTexture({ size: { width, height }, format: this.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT }));
    this.layers[index] = made;
    return made;
  }

  // Records the quads from `first` up to `end`, but for those that are inside a group: its picture is there already.
  record(pass: GPURenderPassEncoder, frame: QuadFrame, sheet: QuadPicture, first: number, end: number): void {
    const runs = this.runs;
    let top = 0, stop = end;
    for (let i = frame.cutCount - 1; i >= 0 && stop > first; i--) {
      const at = frame.cuts + i * CUT_BYTES, quad = mem.readI32(at, 0), image = mem.readI32(at, 4);
      if (quad >= stop) continue;
      if (quad < first) break;
      runs[top] = quad + 1; runs[top + 1] = stop; runs[top + 2] = -1;
      runs[top + 3] = quad; runs[top + 4] = quad + 1; runs[top + 5] = i;
      top += 6;
      stop = image === -1 ? mem.readI32(frame.groups, mem.readI32(at, 8) * GROUP_BYTES) : quad;
    }
    if (stop > first) { runs[top] = first; runs[top + 1] = stop; runs[top + 2] = -1; top += 3; }
    const filters = frame.patchCount > 0 ? this.filters : null;
    let bound: QuadPicture | null = null, using = -1;
    for (let i = top - 3; i >= 0; i -= 3) {
      const from = runs[i]!, to = runs[i + 1]!, cut = runs[i + 2]!;
      if (to <= from) continue;
      let picture: QuadPicture | null = sheet, hole = false;
      if (cut >= 0) {
        const at = frame.cuts + cut * CUT_BYTES, image = mem.readI32(at, 4);
        hole = image === HOLE_CUT;
        picture = hole || image === BEHIND_CUT || image === TINT_CUT ? sheet : image < 0 ? this.layers[mem.readI32(frame.groups, mem.readI32(at, 8) * GROUP_BYTES + 8)] ?? sheet : this.imageOf(image);
      }
      if (picture === null) continue;
      if (filters !== null && cut >= 0 && filters.place(pass, frame, frame.cuts + cut * CUT_BYTES, from, picture)) {
        pass.setVertexBuffer(0, this.quads);
        bound = null;
        using = -1;
        continue;
      }
      for (let at = from; at < to;) {
        const quad = frame.quads + at * QUAD_INSTANCE_BYTES, program = hole ? HOLES : quadProgram(quad, frame.spaces, frame.gradients), next = sameProgram(frame.quads, at, to, frame.spaces, frame.gradients);
        const reads = program < EMOJI ? picture : this.colors ?? picture;
        if (reads !== bound) { pass.setBindGroup(1, reads.group); bound = reads; }
        if (hasCore(program)) {
          if (using !== EDGE) pass.setPipeline(this.pipeline(EDGE));
          pass.draw(10, 1, 0, at);
          this.draws += 1;
          using = EDGE;
        }
        const own = program === PICTURE && picture.solid && mem.readU8(quad, 27) === 255 ? PHOTO : program === EMOJI ? LAYER : program === CUT_EMOJI ? SHAPES : program;
        if (own !== using) { pass.setPipeline(this.pipeline(own)); using = own; }
        pass.draw(program === SHADOW || program === EDGE ? 10 : 4, next - at, 0, at);
        this.draws += 1;
        at = next;
      }
    }
  }
  private imageOf(id: number): QuadPicture | null {
    for (const image of this.images) if (image.id === id) return image;
    return null;
  }

  private begin(encoder: GPUCommandEncoder, view: GPUTextureView, clear: GPUColor, frame: QuadFrame, layer: boolean): GPURenderPassEncoder {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view, clearValue: clear, loadOp: "clear", storeOp: "store" }] });
    const left = layer ? 0 : frame.left, top = layer ? 0 : frame.top;
    pass.setViewport(left, top, frame.width, frame.height, 0, 1);
    pass.setScissorRect(left, top, frame.width, frame.height);
    pass.setBindGroup(0, layer ? this.layerTables : this.tables);
    pass.setVertexBuffer(0, this.quads);
    this.passes += 1;
    return pass;
  }

  // A quad of the whole page fills any part of the target it is stretched over.
  private strip(pass: GPURenderPassEncoder, frame: QuadFrame, sheet: QuadPicture, width: number, top: number, height: number, quad: number): void {
    pass.setViewport(0, top, width, height, 0, 1);
    pass.setScissorRect(0, top, width, height);
    this.record(pass, frame, sheet, quad, quad + 1);
  }

  // The commands first and the data after: the GPU may still be reading the last frame, and only writing has to wait for it.
  encode(frame: QuadFrame, target: GPUTextureView, clear: GPUColor, encoder: GPUCommandEncoder): void {
    this.draws = 0;
    this.passes = 0;
    this.uploadedBytes = 0;
    const strips = frame.strips, total = frame.count + (strips === undefined ? 0 : 2);
    if (total > this.room) {
      while (this.room < total) this.room *= 2;
      this.quads.destroy();
      this.quads = this.device.createBuffer({ size: this.room * QUAD_INSTANCE_BYTES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    const sheet = this.fillSheet(frame);
    if (frame.patchCount > 0) {
      this.filters ??= new QuadFilters(this);
      this.filters.start(frame, clear);
    } else if (this.filters !== null) this.filters.rest();
    for (let layer = 0; layer < frame.layerCount; layer++) {
      let groups = 0;
      for (let g = 0; g < frame.groupCount; g++) {
        const at = frame.groups + g * GROUP_BYTES;
        if (mem.readI32(at, 8) !== layer) continue;
        if (mem.readI32(at, G_PATCH) === 0) groups += 1; else this.filters?.make(encoder, frame, sheet, mem.readI32(at, G_PATCH) - 1, mem.readI32(at, 0), mem.readI32(at, 4));
      }
      if (groups === 0) continue;
      const pass = this.begin(encoder, this.layer(layer, frame.width, frame.height).view, { r: 0, g: 0, b: 0, a: 0 }, frame, true);
      for (let g = 0; g < frame.groupCount; g++) {
        const at = frame.groups + g * GROUP_BYTES;
        if (mem.readI32(at, 8) === layer && mem.readI32(at, G_PATCH) === 0) this.record(pass, frame, sheet, mem.readI32(at, 0), mem.readI32(at, 4));
      }
      pass.end();
    }
    const pass = this.begin(encoder, target, clear, frame, false);
    if (strips !== undefined) {
      if (strips.above > 0) this.strip(pass, frame, sheet, strips.width, 0, strips.above, frame.count);
      if (strips.below > 0) this.strip(pass, frame, sheet, strips.width, strips.height - strips.below, strips.below, frame.count + 1);
      pass.setViewport(frame.left, frame.top, frame.width, frame.height, 0, 1);
      pass.setScissorRect(frame.left, frame.top, frame.width, frame.height);
    }
    this.record(pass, frame, sheet, 0, frame.count);
    pass.end();
    mem.writeF32(this.staging, 0, frame.width);
    mem.writeF32(this.staging, 4, frame.height);
    mem.writeF32(this.staging, 8, 1 / frame.sheetWidth);
    mem.writeF32(this.staging, 12, 1 / frame.sheetHeight);
    mem.writeF32(this.staging, 16, 0);
    mem.writeF32(this.staging, 20, 0);
    mem.writeF32(this.staging, 24, 1 / frame.sheetWidth);
    mem.writeF32(this.staging, 28, 1 / Math.max(frame.colorHeight, 1));
    if (frame.layerCount > 0) this.write(this.layerGlobals, this.staging, GLOBAL_BYTES);
    mem.writeF32(this.staging, 16, frame.left);
    mem.writeF32(this.staging, 20, frame.top);
    this.write(this.globals, this.staging, GLOBAL_BYTES);
    if (frame.patchCount > 0) this.filters?.send(frame);
    this.write(this.quads, frame.quads, total * QUAD_INSTANCE_BYTES);
    this.write(this.spaces, frame.spaces, frame.spaceCount * SPACE_BYTES);
    if (frame.matrixCount > 1) this.write(this.matrices, frame.matrices, frame.matrixCount * MATRIX_BYTES);
    if (frame.gradientTurn !== this.gradientTurn) {
      this.write(this.gradients, frame.gradients, frame.gradientCount * GRADIENT_BYTES);
      this.gradientTurn = frame.gradientTurn;
    }
  }
  write(buffer: GPUBuffer, address: number, bytes: number): void {
    if (bytes === 0) return;
    this.device.queue.writeBufferFromPointer(buffer, 0, address, bytes);
    this.uploadedBytes += bytes;
  }
  render(frame: QuadFrame, target: GPUTextureView, clear: GPUColor): void {
    const encoder = this.device.createCommandEncoder();
    this.encode(frame, target, clear, encoder);
    this.device.queue.submit([encoder.finish()]);
  }
}
