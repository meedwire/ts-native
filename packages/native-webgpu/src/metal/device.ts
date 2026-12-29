// WebGPU on Metal, written in TS and compiled by ntsc. The WGSL translator
// (src/wgsl) produces the MSL; Metal comes with its own types from `apple:`. What is large on the GPU, or few, is given back
// with `nativeRelease` as soon as it is done with; the rest goes with the scope that made it.
//
// Simplifications, documented in WEBGPU_BACKEND.md:
//  - validation failures throw an Error synchronously (no error scopes yet);
//  - `queue.submit` waits for the GPU (no frame overlap yet);
//  - ARM64 only (Apple silicon: shared-storage color textures).
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  MTLCommandBufferStatusError,
  MTLCreateSystemDefaultDevice,
  MTLCullModeBack,
  MTLCullModeFront,
  MTLCullModeNone,
  MTLIndexTypeUInt16,
  MTLIndexTypeUInt32,
  MTLLoadActionClear,
  MTLLoadActionLoad,
  MTLRenderPassDescriptor,
  MTLRenderPipelineDescriptor,
  MTLSamplerDescriptor,
  MTLStorageModePrivate,
  MTLStorageModeShared,
  MTLStoreActionDontCare,
  MTLStoreActionStore,
  MTLTextureDescriptor,
  MTLVertexDescriptor,
  MTLVertexStepFunctionPerInstance,
  MTLVertexStepFunctionPerVertex,
  MTLWindingClockwise,
  MTLWindingCounterClockwise,
} from "apple:Metal";
import type {
  MTLBlitCommandEncoder,
  MTLBuffer,
  MTLCommandBuffer,
  MTLCommandQueue,
  MTLDevice,
  MTLFunction,
  MTLLibrary,
  MTLOrigin,
  MTLRenderCommandEncoder,
  MTLRenderPipelineState,
  MTLSamplerState,
  MTLScissorRect,
  MTLSize,
  MTLTexture,
} from "apple:Metal";
import { CAMetalLayer } from "apple:QuartzCore";
import type { CAMetalDrawable } from "apple:QuartzCore";
import {
  addressMode,
  blendFactor,
  blendOperation,
  bytesPerTexel,
  colorWriteMask,
  compareFunction,
  isDepthFormat,
  pixelFormat,
  primitiveType,
  samplerFilter,
  samplerMipFilter,
  textureType,
  textureUsage,
  vertexFormat,
  viewTextureType,
} from "./format.ts";
import { analyzeWgsl, formatDiagnostic } from "../wgsl/index.ts";
import type { CheckedModule } from "../wgsl/index.ts";
import { writeMsl } from "../wgsl/msl.ts";
import type { BindingSlot, EntryPointInfo, ResourceInfo } from "../wgsl/reflect.ts";
import type {
  GPUAdapter,
  GPUBindGroup,
  GPUBindGroupLayout,
  GPUBuffer,
  GPUDevice,
  GPUPipelineLayout,
  GPUQueue,
  GPURenderPipeline,
  GPUSampler,
  GPUShaderModule,
  GPUTexture,
  GPUCanvasAlphaMode,
  GPUTextureFormat,
  GPUTextureView,
  GPUBindGroupDescriptor,
  GPUBindGroupLayoutDescriptor,
  GPUBindingResource,
  GPUBufferBinding,
  GPUBufferDescriptor,
  GPUColor,
  GPUCommandBuffer,
  GPUCommandEncoder,
  GPUExtent3D,
  GPUImageCopyBuffer,
  GPUImageCopyTexture,
  GPUImageDataLayout,
  GPUIndexFormat,
  GPUObjectDescriptorBase,
  GPUPipelineLayoutDescriptor,
  GPURenderPassDescriptor,
  GPURenderPassEncoder,
  GPURenderPipelineDescriptor,
  GPUSamplerDescriptor,
  GPUShaderModuleDescriptor,
  GPUTextureDescriptor,
  GPUTextureViewDescriptor,
} from "../api.ts";

// Metal's buffer argument table has 31 slots. Bind-group buffers count up from 0;
// vertex buffer i lives at slot 30 - i.
const VERTEX_BUFFER_TOP = 30;
const MAX_VERTEX_BUFFERS = 8;
const MAX_BIND_GROUPS = 4;

const STAGE_VERTEX = 1;
const STAGE_FRAGMENT = 2;

const metalMemory = foreign.lib("c");
const metalRoom = metalMemory.fn<(bytes: usize) => ptr>("malloc");
const metalRoomEnd = metalMemory.fn<(at: ptr) => void>("free");

function gpuError(message: string): Error {
  return new Error("WebGPU: " + message);
}

function check(ok: boolean, message: string): void {
  if (!ok) throw gpuError(message);
}

// Narrowing helpers: the API takes interface types; the implementation needs its
// own classes. `instanceof` narrows without a cast (ntsc Strong forbids casts through unknown).
function bufferOf(x: GPUBuffer): MetalBuffer {
  if (x instanceof MetalBuffer) return x;
  throw gpuError("expected a buffer created by this device");
}
function textureOf(x: GPUTexture): MetalTexture {
  if (x instanceof MetalTexture) return x;
  throw gpuError("expected a texture created by this device");
}
function textureViewOf(x: GPUBindingResource): MetalTextureView {
  if (x instanceof MetalTextureView) return x;
  throw gpuError("expected a texture view created by this device");
}
function samplerOf(x: GPUBindingResource): MetalSampler {
  if (x instanceof MetalSampler) return x;
  throw gpuError("expected a sampler created by this device");
}
function shaderModuleOf(x: GPUShaderModule): MetalShaderModule {
  if (x instanceof MetalShaderModule) return x;
  throw gpuError("expected a shader module created by this device");
}
function bindGroupLayoutOf(x: GPUBindGroupLayout): MetalBindGroupLayout {
  if (x instanceof MetalBindGroupLayout) return x;
  throw gpuError("expected a bind group layout created by this device");
}
function pipelineLayoutOf(x: GPUPipelineLayout): MetalPipelineLayout {
  if (x instanceof MetalPipelineLayout) return x;
  throw gpuError("expected a pipeline layout created by this device");
}

// What Metal answers, or an error: the header lets most of it be missing.
function metalMade<T>(made: T | null, message: string): T {
  if (made === null) throw gpuError(message);
  return made;
}
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function metalOriginOf(at: GPUImageCopyTexture): MTLOrigin {
  const origin = at.origin;
  if (origin === undefined) return { x: 0, y: 0, z: 0 };
  return { x: origin.x === undefined ? 0 : origin.x, y: origin.y === undefined ? 0 : origin.y, z: origin.z === undefined ? 0 : origin.z };
}
function metalSizeOf(size: GPUExtent3D): MTLSize {
  return { width: extentWidth(size), height: extentHeight(size), depth: extentDepth(size) };
}

function extentWidth(e: GPUExtent3D): number {
  return e.width;
}
function extentHeight(e: GPUExtent3D): number {
  return e.height === undefined ? 1 : e.height;
}
function extentDepth(e: GPUExtent3D): number {
  return e.depthOrArrayLayers === undefined ? 1 : e.depthOrArrayLayers;
}

// ---- buffer ------------------------------------------------------------------------------

export class MetalBuffer {
  label: string;
  size: number;
  usage: number;
  handle: MTLBuffer;
  contents: ptr;
  device: MetalDevice;
  destroyed: boolean;
  // 0 unmapped, 1 mapped for reading, 2 mapped for writing
  mapState: number;
  mappedOffset: number;
  mappedCopy: ArrayBuffer | null;

  constructor(device: MetalDevice, descriptor: GPUBufferDescriptor) {
    check(descriptor.size > 0, "buffer size must be greater than 0");
    this.device = device;
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.size = descriptor.size;
    this.usage = descriptor.usage;
    this.destroyed = false;
    this.mapState = 0;
    this.mappedOffset = 0;
    this.mappedCopy = null;
    // Round up to a multiple of 4: copy commands work in 4-byte units.
    const length = Math.ceil(descriptor.size / 4) * 4;
    this.handle = metalMade(device.handle.newBufferWithLengthOptions(length, 0), "could not allocate a " + length + "-byte buffer");
    this.contents = this.handle.contents();
    mem.fill(this.contents, 0, length);
    if (descriptor.mappedAtCreation === true) {
      this.mapState = 2;
      this.mappedCopy = new ArrayBuffer(descriptor.size);
    }
  }

  mapAsync(mode: number, offset?: number, size?: number): Promise<void> {
    check(!this.destroyed, "buffer is destroyed");
    check(this.mapState === 0, "buffer is already mapped");
    check(mode === 1 || mode === 2, "mapAsync mode must be MAP_READ or MAP_WRITE");
    if (mode === 1) check((this.usage & 1) !== 0, "buffer was not created with MAP_READ");
    else check((this.usage & 2) !== 0, "buffer was not created with MAP_WRITE");
    this.mapState = mode === 1 ? 1 : 2;
    this.mappedOffset = offset === undefined ? 0 : offset;
    const length = size === undefined ? this.size - this.mappedOffset : size;
    this.mappedCopy = new ArrayBuffer(length);
    if (mode === 1) {
      this.device.queue.completePending();
      const bytes = new Uint8Array(this.mappedCopy);
      mem.copy(mem.bytes(bytes), this.contents + this.mappedOffset, length);
    }
    return Promise.resolve();
  }

  getMappedRange(offset?: number, size?: number): ArrayBuffer {
    check(this.mapState !== 0 && this.mappedCopy !== null, "buffer is not mapped");
    return this.mappedCopy!;
  }

  unmap(): void {
    check(this.mapState !== 0, "buffer is not mapped");
    if (this.mapState === 2 && this.mappedCopy !== null) {
      this.device.queue.completePending();
      const bytes = new Uint8Array(this.mappedCopy);
      mem.copy(this.contents + this.mappedOffset, mem.bytes(bytes), bytes.length);
    }
    this.mapState = 0;
    this.mappedCopy = null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.handle.nativeRelease();
  }
}

// ---- texture -------------------------------------------------------------------------------

export class MetalTexture {
  label: string;
  width: number;
  height: number;
  depthOrArrayLayers: number;
  mipLevelCount: number;
  sampleCount: number;
  dimension: "1d" | "2d" | "3d";
  format: GPUTextureFormat;
  usage: number;
  handle: MTLTexture;
  destroyed: boolean;
  // Set for textures that wrap a surface drawable.
  drawable: CAMetalDrawable | null;
  // The views of this texture, which go with it: a view has no `destroy` of its own.
  views: MetalTextureView[];
  // The view of the whole texture, the same one every time.
  whole: MetalTextureView | null;

  constructor(device: MetalDevice, descriptor: GPUTextureDescriptor, existing: MTLTexture | null) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.width = extentWidth(descriptor.size);
    this.height = extentHeight(descriptor.size);
    this.depthOrArrayLayers = extentDepth(descriptor.size);
    this.mipLevelCount = descriptor.mipLevelCount === undefined ? 1 : descriptor.mipLevelCount;
    this.sampleCount = descriptor.sampleCount === undefined ? 1 : descriptor.sampleCount;
    this.dimension = descriptor.dimension === undefined ? "2d" : descriptor.dimension;
    this.format = descriptor.format;
    this.usage = descriptor.usage;
    this.destroyed = false;
    this.drawable = null;
    this.views = [];
    this.whole = null;
    if (existing !== null) {
      this.handle = existing;
      return;
    }
    const fmt = pixelFormat(descriptor.format);
    check(fmt !== 0, "unsupported texture format '" + descriptor.format + "'");
    check(this.width > 0 && this.height > 0 && this.depthOrArrayLayers > 0, "texture dimensions must be greater than 0");
    const d = MTLTextureDescriptor.new();
    d.textureType = textureType(this.dimension, this.depthOrArrayLayers, this.sampleCount);
    d.pixelFormat = fmt;
    d.width = this.width;
    d.height = this.height;
    if (this.dimension === "3d") d.depth = this.depthOrArrayLayers;
    else if (this.depthOrArrayLayers > 1) d.arrayLength = this.depthOrArrayLayers;
    d.mipmapLevelCount = this.mipLevelCount;
    d.sampleCount = this.sampleCount;
    d.usage = textureUsage(descriptor.usage);
    const privateStorage = isDepthFormat(descriptor.format) || this.sampleCount > 1;
    d.storageMode = privateStorage ? MTLStorageModePrivate : MTLStorageModeShared;
    this.handle = metalMade(device.handle.newTextureWithDescriptor(d), "could not create a " + this.width + "x" + this.height + " " + descriptor.format + " texture");
  }

  createView(descriptor?: GPUTextureViewDescriptor): MetalTextureView {
    check(!this.destroyed, "texture is destroyed");
    if (descriptor === undefined && this.whole !== null) return this.whole;
    const view = new MetalTextureView(this, descriptor);
    if (descriptor === undefined) this.whole = view;
    this.views.push(view);
    return view;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const view of this.views) view.handle.nativeRelease();
    this.views = [];
    this.whole = null;
    this.handle.nativeRelease();
  }
}

export class MetalTextureView {
  label: string;
  texture: MetalTexture;
  // The one of the texture itself, for a view of the whole.
  handle: MTLTexture;
  format: GPUTextureFormat;

  constructor(texture: MetalTexture, descriptor?: GPUTextureViewDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.texture = texture;
    this.format = descriptor !== undefined && descriptor.format !== undefined ? descriptor.format : texture.format;
    const whole =
      descriptor === undefined ||
      (descriptor.format === undefined &&
        descriptor.dimension === undefined &&
        descriptor.baseMipLevel === undefined &&
        descriptor.mipLevelCount === undefined &&
        descriptor.baseArrayLayer === undefined &&
        descriptor.arrayLayerCount === undefined);
    if (whole) {
      this.handle = texture.handle;
      return;
    }
    const baseMip = descriptor.baseMipLevel === undefined ? 0 : descriptor.baseMipLevel;
    const mips = descriptor.mipLevelCount === undefined ? texture.mipLevelCount - baseMip : descriptor.mipLevelCount;
    const baseLayer = descriptor.baseArrayLayer === undefined ? 0 : descriptor.baseArrayLayer;
    const layers = descriptor.arrayLayerCount === undefined ? texture.depthOrArrayLayers - baseLayer : descriptor.arrayLayerCount;
    const dim = descriptor.dimension === undefined ? (texture.dimension === "3d" ? "3d" : texture.depthOrArrayLayers > 1 ? "2d-array" : "2d") : descriptor.dimension;
    const made = texture.handle.newTextureViewWithPixelFormatTextureTypeLevelsSlices(
      pixelFormat(this.format),
      viewTextureType(dim),
      { location: baseMip, length: mips },
      { location: baseLayer, length: dim === "3d" ? 1 : layers },
    );
    this.handle = metalMade(made, "could not create a texture view");
  }
}

// ---- sampler -------------------------------------------------------------------------------

export class MetalSampler {
  label: string;
  handle: MTLSamplerState;

  constructor(device: MetalDevice, descriptor?: GPUSamplerDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    const d = MTLSamplerDescriptor.new();
    const u = descriptor !== undefined && descriptor.addressModeU !== undefined ? descriptor.addressModeU : "clamp-to-edge";
    const v = descriptor !== undefined && descriptor.addressModeV !== undefined ? descriptor.addressModeV : "clamp-to-edge";
    const w = descriptor !== undefined && descriptor.addressModeW !== undefined ? descriptor.addressModeW : "clamp-to-edge";
    d.sAddressMode = addressMode(u);
    d.tAddressMode = addressMode(v);
    d.rAddressMode = addressMode(w);
    d.magFilter = samplerFilter(descriptor !== undefined && descriptor.magFilter !== undefined ? descriptor.magFilter : "nearest");
    d.minFilter = samplerFilter(descriptor !== undefined && descriptor.minFilter !== undefined ? descriptor.minFilter : "nearest");
    d.mipFilter = samplerMipFilter(descriptor !== undefined && descriptor.mipmapFilter !== undefined ? descriptor.mipmapFilter : "nearest");
    d.lodMinClamp = descriptor !== undefined && descriptor.lodMinClamp !== undefined ? descriptor.lodMinClamp : 0;
    d.lodMaxClamp = descriptor !== undefined && descriptor.lodMaxClamp !== undefined ? descriptor.lodMaxClamp : 32;
    if (descriptor !== undefined && descriptor.maxAnisotropy !== undefined) d.maxAnisotropy = descriptor.maxAnisotropy;
    if (descriptor !== undefined && descriptor.compare !== undefined) d.compareFunction = compareFunction(descriptor.compare);
    this.handle = metalMade(device.handle.newSamplerStateWithDescriptor(d), "could not create a sampler");
  }
}

// ---- shader module ---------------------------------------------------------------------------

// A module as Metal compiled it, for the places a layout gives to its bindings.
interface MetalShaderLibrary { places: string; handle: MTLLibrary; entryPoints: EntryPointInfo[] }

export class MetalShaderModule {
  label: string;
  source: string;
  checked: CheckedModule;
  // Every stage of every pipeline of a module with the same places is a function of one library.
  libraries: MetalShaderLibrary[] = [];

  constructor(descriptor: GPUShaderModuleDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.source = descriptor.code;
    const analysis = analyzeWgsl(descriptor.code);
    if (!analysis.ok || analysis.checked === null) {
      let text = "";
      for (let i = 0; i < analysis.diagnostics.length; i++) text += "\n  " + formatDiagnostic(analysis.diagnostics[i]!);
      throw gpuError("shader module '" + this.label + "' has errors:" + text);
    }
    this.checked = analysis.checked;
  }
}

// ---- bind group layout ---------------------------------------------------------------------------

// 0 buffer, 1 texture, 2 sampler
export interface LayoutEntry {
  binding: number;
  visibility: number;
  kind: number;
  bufferType: string;
  hasDynamicOffset: boolean;
  sampleType: string;
  viewDimension: string;
  multisampled: boolean;
  samplerType: string;
}

export class MetalBindGroupLayout {
  label: string;
  entries: LayoutEntry[];

  constructor(descriptor: GPUBindGroupLayoutDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.entries = [];
    for (let i = 0; i < descriptor.entries.length; i++) {
      const e = descriptor.entries[i]!;
      for (let k = 0; k < this.entries.length; k++) {
        check(this.entries[k]!.binding !== e.binding, "bind group layout has two entries for binding " + e.binding);
      }
      let kind = -1;
      if (e.buffer !== undefined) kind = 0;
      else if (e.texture !== undefined) kind = 1;
      else if (e.sampler !== undefined) kind = 2;
      check(kind >= 0, "bind group layout entry " + e.binding + " needs a buffer, texture or sampler");
      const entry: LayoutEntry = {
        binding: e.binding,
        visibility: e.visibility,
        kind,
        bufferType: e.buffer !== undefined && e.buffer.type !== undefined ? e.buffer.type : "uniform",
        hasDynamicOffset: e.buffer !== undefined && e.buffer.hasDynamicOffset === true,
        sampleType: e.texture !== undefined && e.texture.sampleType !== undefined ? e.texture.sampleType : "float",
        viewDimension: e.texture !== undefined && e.texture.viewDimension !== undefined ? e.texture.viewDimension : "2d",
        multisampled: e.texture !== undefined && e.texture.multisampled === true,
        samplerType: e.sampler !== undefined && e.sampler.type !== undefined ? e.sampler.type : "filtering",
      };
      this.entries.push(entry);
    }
  }
}

// One bound resource of a bind group.
export interface SlotEntry {
  group: number;
  binding: number;
  kind: number;
  slot: number;
  visibility: number;
  hasDynamicOffset: boolean;
}

export class MetalPipelineLayout {
  label: string;
  bindGroupLayouts: MetalBindGroupLayout[];
  slots: SlotEntry[];
  bufferCount: number;

  constructor(layouts: MetalBindGroupLayout[], label: string) {
    check(layouts.length <= MAX_BIND_GROUPS, "at most " + MAX_BIND_GROUPS + " bind groups are supported");
    this.label = label;
    this.bindGroupLayouts = layouts;
    this.slots = [];
    let buffers = 0;
    let textures = 0;
    let samplers = 0;
    for (let g = 0; g < layouts.length; g++) {
      const sorted = layouts[g]!.entries.slice();
      sorted.sort((a, b) => a.binding - b.binding);
      for (let i = 0; i < sorted.length; i++) {
        const e = sorted[i]!;
        let slot = 0;
        if (e.kind === 0) slot = buffers++;
        else if (e.kind === 1) slot = textures++;
        else slot = samplers++;
        const s: SlotEntry = { group: g, binding: e.binding, kind: e.kind, slot, visibility: e.visibility, hasDynamicOffset: e.hasDynamicOffset };
        this.slots.push(s);
      }
    }
    this.bufferCount = buffers;
    check(buffers <= VERTEX_BUFFER_TOP - MAX_VERTEX_BUFFERS + 1, "too many buffer bindings (" + buffers + ")");
  }

  bindingSlots(): BindingSlot[] {
    const out: BindingSlot[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      const b: BindingSlot = {
        group: s.group,
        binding: s.binding,
        buffer: s.kind === 0 ? s.slot : -1,
        texture: s.kind === 1 ? s.slot : -1,
        sampler: s.kind === 2 ? s.slot : -1,
      };
      out.push(b);
    }
    return out;
  }
}

// ---- bind group -----------------------------------------------------------------------------------

export interface BoundEntry {
  binding: number;
  kind: number;
  buffer: MetalBuffer | null;
  offset: number;
  size: number;
  textureView: MetalTextureView | null;
  sampler: MetalSampler | null;
}

export class MetalBindGroup {
  label: string;
  layout: MetalBindGroupLayout;
  entries: BoundEntry[];

  constructor(descriptor: GPUBindGroupDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.layout = bindGroupLayoutOf(descriptor.layout);
    this.entries = [];
    const layoutEntries = this.layout.entries;
    check(descriptor.entries.length === layoutEntries.length, "bind group has " + descriptor.entries.length + " entries but its layout has " + layoutEntries.length);
    for (let i = 0; i < layoutEntries.length; i++) {
      const le = layoutEntries[i]!;
      let found: GPUBindingResource | null = null;
      for (let k = 0; k < descriptor.entries.length; k++) {
        if (descriptor.entries[k]!.binding === le.binding) found = descriptor.entries[k]!.resource;
      }
      check(found !== null, "bind group is missing binding " + le.binding);
      const bound: BoundEntry = { binding: le.binding, kind: le.kind, buffer: null, offset: 0, size: 0, textureView: null, sampler: null };
      const resource = found as GPUBindingResource;
      if (le.kind === 0) {
        check(!(resource instanceof MetalSampler) && !(resource instanceof MetalTextureView), "binding " + le.binding + " expects a buffer binding (use bufferBinding())");
        const bb = resource as GPUBufferBinding;
        const buffer = bufferOf(bb.buffer);
        const needed = le.bufferType === "uniform" ? 0x40 : 0x80;
        check((buffer.usage & needed) !== 0, "binding " + le.binding + ": buffer lacks " + (le.bufferType === "uniform" ? "UNIFORM" : "STORAGE") + " usage");
        const offset = bb.offset === undefined ? 0 : bb.offset;
        const size = bb.size === undefined ? buffer.size - offset : bb.size;
        check(offset + size <= buffer.size, "binding " + le.binding + ": range exceeds the buffer");
        bound.buffer = buffer;
        bound.offset = offset;
        bound.size = size;
      } else if (le.kind === 1) {
        const view = textureViewOf(resource);
        check((view.texture.usage & 4) !== 0, "binding " + le.binding + ": texture lacks TEXTURE_BINDING usage");
        bound.textureView = view;
      } else {
        const sampler = samplerOf(resource);
        bound.sampler = sampler;
      }
      this.entries.push(bound);
    }
  }
}

// ---- render pipeline ---------------------------------------------------------------------------------

function stageOfFragmentRequired(m: MetalShaderModule, name: string | undefined, stage: string): EntryPointInfo | null {
  // The MSL (and so the entry-point list) is generated per pipeline; here we only
  // pick the source entry point from the checked module.
  const fns = m.checked.entryPoints;
  let pick: string = "";
  let count = 0;
  for (let i = 0; i < fns.length; i++) {
    if (fns[i]!.stage !== stage) continue;
    count++;
    if (name !== undefined && fns[i]!.name === name) pick = fns[i]!.name;
    if (name === undefined) pick = fns[i]!.name;
  }
  if (name === undefined && count > 1) throw gpuError("shader module has several " + stage + " entry points; entryPoint is required");
  if (pick === "") throw gpuError("shader module has no " + stage + " entry point" + (name === undefined ? "" : " named '" + name + "'"));
  const info: EntryPointInfo = { name: pick, targetName: "", stage: stage as "vertex" | "fragment", inputs: [], outputs: [], resources: [] };
  return info;
}

function visibilityFor(stage: string): number {
  return stage === "vertex" ? STAGE_VERTEX : stage === "fragment" ? STAGE_FRAGMENT : 4;
}

function layoutEntryFromResource(r: ResourceInfo, visibility: number): LayoutEntry {
  let kind = 0;
  let sampleType = "float";
  let viewDimension = "2d";
  let multisampled = false;
  let samplerType = "filtering";
  if (r.kind === "texture") {
    kind = 1;
    if (r.type.kind === "texture") {
      sampleType = r.type.depth ? "depth" : r.type.sampled === "i32" ? "sint" : r.type.sampled === "u32" ? "uint" : "float";
      viewDimension = r.type.dim === "2d_array" ? "2d-array" : r.type.dim === "cube_array" ? "cube-array" : r.type.dim;
      multisampled = r.type.multisampled;
    }
  } else if (r.kind === "sampler" || r.kind === "comparison-sampler") {
    kind = 2;
    samplerType = r.kind === "comparison-sampler" ? "comparison" : "filtering";
  }
  return {
    binding: r.binding,
    visibility,
    kind,
    bufferType: "uniform",
    hasDynamicOffset: false,
    sampleType,
    viewDimension,
    multisampled,
    samplerType,
  };
}

interface CompiledStage {
  function_: MTLFunction;
  info: EntryPointInfo;
}

function libraryOf(module: MetalShaderModule, slots: BindingSlot[]): MetalShaderLibrary {
  let places = "";
  for (const slot of slots) places += slot.group + ":" + slot.binding + ":" + slot.buffer + ":" + slot.texture + ":" + slot.sampler + ";";
  for (const known of module.libraries) if (known.places === places) return known;
  const result = writeMsl(module.checked, { bindings: slots });
  if (!result.ok) {
    let text = "";
    for (let i = 0; i < result.diagnostics.length; i++) text += "\n  " + formatDiagnostic(result.diagnostics[i]!);
    throw gpuError("could not translate shader '" + module.label + "' to Metal:" + text);
  }
  const made: MetalShaderLibrary = { places, handle: metalLibrary(module.label, result.code), entryPoints: result.entryPoints };
  module.libraries.push(made);
  return made;
}

function metalLibrary(label: string, code: string): MTLLibrary {
  try {
    return MetalDevice.shared!.handle.newLibraryWithSourceOptions(code, null);
  } catch (error) {
    throw gpuError("Metal rejected the shader '" + label + "': " + reasonOf(error) + "\n" + code);
  }
}

function compileStage(module: MetalShaderModule, entry: string, stage: string, slots: BindingSlot[]): CompiledStage {
  const library = libraryOf(module, slots);
  let info: EntryPointInfo | null = null;
  for (const point of library.entryPoints) if (point.name === entry && point.stage === stage) info = point;
  check(info !== null, "entry point '" + entry + "' is not a " + stage + " entry point");
  const name = (info as EntryPointInfo).targetName;
  const compiled: CompiledStage = { function_: metalMade(library.handle.newFunctionWithName(name), "Metal has no function '" + name + "'"), info: info as EntryPointInfo };
  return compiled;
}

export class MetalRenderPipeline {
  label: string;
  handle: MTLRenderPipelineState;
  layout: MetalPipelineLayout;
  autoLayouts: MetalBindGroupLayout[];
  topology: string;
  cullMode: string;
  frontFace: string;
  vertexBufferCount: number;
  isAuto: boolean;

  constructor(device: MetalDevice, descriptor: GPURenderPipelineDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    const vmodule = shaderModuleOf(descriptor.vertex.module);
    const fmodule = descriptor.fragment !== undefined ? shaderModuleOf(descriptor.fragment.module) : null;
    const vpick = stageOfFragmentRequired(vmodule, descriptor.vertex.entryPoint, "vertex")!;
    const fpick = fmodule !== null && descriptor.fragment !== undefined ? stageOfFragmentRequired(fmodule, descriptor.fragment.entryPoint, "fragment")! : null;

    this.autoLayouts = [];
    this.isAuto = descriptor.layout === "auto";
    if (descriptor.layout === "auto") {
      this.layout = this.deriveLayout(vmodule, vpick.name, fmodule, fpick === null ? "" : fpick.name);
    } else {
      this.layout = pipelineLayoutOf(descriptor.layout);
    }
    const slots = this.layout.bindingSlots();
    const vs = compileStage(vmodule, vpick.name, "vertex", slots);
    const fs = fmodule !== null && fpick !== null ? compileStage(fmodule, fpick.name, "fragment", slots) : null;

    // Every shader resource must be present in the layout with a matching kind.
    this.validateResources(vs.info, STAGE_VERTEX);
    if (fs !== null) this.validateResources(fs.info, STAGE_FRAGMENT);

    const buffers = descriptor.vertex.buffers === undefined ? [] : descriptor.vertex.buffers;
    check(buffers.length <= MAX_VERTEX_BUFFERS, "at most " + MAX_VERTEX_BUFFERS + " vertex buffers are supported");
    this.vertexBufferCount = buffers.length;
    for (let i = 0; i < vs.info.inputs.length; i++) {
      const input = vs.info.inputs[i]!;
      if (input.location < 0) continue;
      let have = false;
      for (let b = 0; b < buffers.length; b++) {
        for (let a = 0; a < buffers[b]!.attributes.length; a++) {
          if (buffers[b]!.attributes[a]!.shaderLocation === input.location) have = true;
        }
      }
      check(have, "vertex shader reads @location(" + input.location + ") but no vertex attribute provides it");
    }

    const desc = MTLRenderPipelineDescriptor.new();
    desc.vertexFunction = vs.function_;
    if (fs !== null) desc.fragmentFunction = fs.function_;

    if (buffers.length > 0) {
      const vd = MTLVertexDescriptor.new();
      const attributes = vd.attributes;
      const layouts = vd.layouts;
      for (let b = 0; b < buffers.length; b++) {
        const buf = buffers[b]!;
        const slot = VERTEX_BUFFER_TOP - b;
        const lay = layouts.objectAtIndexedSubscript(slot);
        lay.stride = buf.arrayStride;
        lay.stepFunction = buf.stepMode === "instance" ? MTLVertexStepFunctionPerInstance : MTLVertexStepFunctionPerVertex;
        lay.stepRate = 1;
        for (let a = 0; a < buf.attributes.length; a++) {
          const attr = buf.attributes[a]!;
          const fmt = vertexFormat(attr.format);
          check(fmt !== 0, "unsupported vertex format '" + attr.format + "'");
          const at = attributes.objectAtIndexedSubscript(attr.shaderLocation);
          at.format = fmt;
          at.offset = attr.offset;
          at.bufferIndex = slot;
        }
      }
      desc.vertexDescriptor = vd;
    }

    if (descriptor.fragment !== undefined) {
      const targets = descriptor.fragment.targets;
      const colorAttachments = desc.colorAttachments;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i]!;
        const att = colorAttachments.objectAtIndexedSubscript(i);
        const fmt = pixelFormat(t.format);
        check(fmt !== 0, "unsupported color target format '" + t.format + "'");
        att.pixelFormat = fmt;
        att.writeMask = colorWriteMask(t.writeMask === undefined ? 0xf : t.writeMask);
        if (t.blend !== undefined) {
          att.blendingEnabled = true;
          const c = t.blend.color;
          const a = t.blend.alpha;
          att.rgbBlendOperation = blendOperation(c.operation === undefined ? "add" : c.operation);
          att.sourceRGBBlendFactor = blendFactor(c.srcFactor === undefined ? "one" : c.srcFactor);
          att.destinationRGBBlendFactor = blendFactor(c.dstFactor === undefined ? "zero" : c.dstFactor);
          att.alphaBlendOperation = blendOperation(a.operation === undefined ? "add" : a.operation);
          att.sourceAlphaBlendFactor = blendFactor(a.srcFactor === undefined ? "one" : a.srcFactor);
          att.destinationAlphaBlendFactor = blendFactor(a.dstFactor === undefined ? "zero" : a.dstFactor);
        }
      }
      if (fs !== null) {
        for (let i = 0; i < fs.info.outputs.length; i++) {
          const o = fs.info.outputs[i]!;
          if (o.location >= 0) check(o.location < targets.length, "fragment shader writes @location(" + o.location + ") but the pipeline has " + targets.length + " color targets");
        }
      }
    }

    const prim = descriptor.primitive;
    this.topology = prim !== undefined && prim.topology !== undefined ? prim.topology : "triangle-list";
    this.cullMode = prim !== undefined && prim.cullMode !== undefined ? prim.cullMode : "none";
    this.frontFace = prim !== undefined && prim.frontFace !== undefined ? prim.frontFace : "ccw";

    try {
      this.handle = device.handle.newRenderPipelineStateWithDescriptor(desc);
    } catch (error) {
      throw gpuError("Metal could not create the render pipeline '" + this.label + "': " + reasonOf(error));
    }
  }

  deriveLayout(vmodule: MetalShaderModule, ventry: string, fmodule: MetalShaderModule | null, fentry: string): MetalPipelineLayout {
    // Compile once with no bindings just to read each stage's resources.
    const groups: MetalBindGroupLayout[] = [];
    const addStage = (m: MetalShaderModule, entry: string, stage: string): void => {
      const r = writeMsl(m.checked);
      check(r.ok, "could not translate the shader to derive an automatic layout");
      for (let i = 0; i < r.entryPoints.length; i++) {
        const ep = r.entryPoints[i]!;
        if (ep.name !== entry || ep.stage !== stage) continue;
        for (let k = 0; k < ep.resources.length; k++) {
          const res = ep.resources[k]!;
          while (groups.length <= res.group) groups.push(new MetalBindGroupLayout({ entries: [] }));
          const g = groups[res.group]!;
          let existing: LayoutEntry | null = null;
          for (let q = 0; q < g.entries.length; q++) if (g.entries[q]!.binding === res.binding) existing = g.entries[q]!;
          if (existing !== null) existing.visibility = existing.visibility | visibilityFor(stage);
          else g.entries.push(layoutEntryFromResource(res, visibilityFor(stage)));
        }
      }
    };
    addStage(vmodule, ventry, "vertex");
    if (fmodule !== null) addStage(fmodule, fentry, "fragment");
    this.autoLayouts = groups;
    return new MetalPipelineLayout(groups, "auto");
  }

  validateResources(info: EntryPointInfo, stageBit: number): void {
    for (let i = 0; i < info.resources.length; i++) {
      const r = info.resources[i]!;
      let found: SlotEntry | null = null;
      for (let k = 0; k < this.layout.slots.length; k++) {
        const s = this.layout.slots[k]!;
        if (s.group === r.group && s.binding === r.binding) found = s;
      }
      check(found !== null, "shader uses @group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') which the pipeline layout does not define");
      const s = found as SlotEntry;
      const want = r.kind === "uniform-buffer" ? 0 : r.kind === "texture" ? 1 : 2;
      check(s.kind === want, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') has a different resource type in the layout");
      check((s.visibility & stageBit) !== 0, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') is not visible to this shader stage in the layout");
    }
  }

  getBindGroupLayout(index: number): MetalBindGroupLayout {
    check(index >= 0 && index < this.layout.bindGroupLayouts.length, "bind group layout " + index + " does not exist");
    return this.layout.bindGroupLayouts[index]!;
  }
}

// ---- command encoding ----------------------------------------------------------------------------------

export class MetalCommandBuffer {
  label: string;
  handle: MTLCommandBuffer;
  drawables: CAMetalDrawable[];
  submitted: boolean;

  constructor(handle: MTLCommandBuffer, drawables: CAMetalDrawable[]) {
    this.label = "";
    this.handle = handle;
    this.drawables = drawables;
    this.submitted = false;
  }
}

function indexSize(format: string): number {
  return format === "uint16" ? 2 : 4;
}

const metalScissor: MTLScissorRect = { x: 0, y: 0, width: 0, height: 0 };

export class MetalRenderPassEncoder {
  label: string;
  enc: MTLRenderCommandEncoder;
  parent: MetalCommandEncoder;
  pipeline: MetalRenderPipeline | null;
  bindGroups: (MetalBindGroup | null)[];
  dynamicOffsets: number[][];
  dirtyGroups: boolean[];
  vertexBufferSet: boolean[];
  indexBuffer: MetalBuffer | null;
  indexFormat: string;
  indexOffset: number;
  ended: boolean;
  pipelineChanged: boolean;

  constructor(parent: MetalCommandEncoder, enc: MTLRenderCommandEncoder) {
    this.label = "";
    this.parent = parent;
    this.enc = enc;
    this.pipeline = null;
    this.bindGroups = [null, null, null, null];
    this.dynamicOffsets = [[], [], [], []];
    this.dirtyGroups = [false, false, false, false];
    this.vertexBufferSet = [false, false, false, false, false, false, false, false];
    this.indexBuffer = null;
    this.indexFormat = "uint32";
    this.indexOffset = 0;
    this.ended = false;
    this.pipelineChanged = false;
  }

  setPipeline(pipeline: MetalRenderPipeline): void {
    check(!this.ended, "render pass has ended");
    this.pipeline = pipeline;
    this.pipelineChanged = true;
    this.enc.setRenderPipelineState(pipeline.handle);
    this.enc.setCullMode(pipeline.cullMode === "front" ? MTLCullModeFront : pipeline.cullMode === "back" ? MTLCullModeBack : MTLCullModeNone);
    // Metal's default winding is clockwise; WebGPU's front face defaults to counter-clockwise.
    this.enc.setFrontFacingWinding(pipeline.frontFace === "cw" ? MTLWindingClockwise : MTLWindingCounterClockwise);
    for (let g = 0; g < MAX_BIND_GROUPS; g++) this.dirtyGroups[g] = true;
  }

  setBindGroup(index: number, bindGroup: MetalBindGroup, dynamicOffsets?: number[]): void {
    check(!this.ended, "render pass has ended");
    if (!(index >= 0 && index < MAX_BIND_GROUPS)) throw gpuError("bind group index " + index + " is out of range");
    this.bindGroups[index] = bindGroup;
    this.dynamicOffsets[index] = dynamicOffsets === undefined ? [] : dynamicOffsets;
    this.dirtyGroups[index] = true;
  }

  setVertexBuffer(slot: number, buffer: MetalBuffer, offset?: number, size?: number): void {
    check(!this.ended, "render pass has ended");
    if (!(slot >= 0 && slot < MAX_VERTEX_BUFFERS)) throw gpuError("vertex buffer slot " + slot + " is out of range");
    check((buffer.usage & 0x20) !== 0, "buffer lacks VERTEX usage");
    this.enc.setVertexBufferOffsetAtIndex(buffer.handle, offset === undefined ? 0 : offset, VERTEX_BUFFER_TOP - slot);
    this.vertexBufferSet[slot] = true;
  }

  setIndexBuffer(buffer: MetalBuffer, format: GPUIndexFormat, offset?: number, size?: number): void {
    check(!this.ended, "render pass has ended");
    check((buffer.usage & 0x10) !== 0, "buffer lacks INDEX usage");
    this.indexBuffer = buffer;
    this.indexFormat = format;
    this.indexOffset = offset === undefined ? 0 : offset;
  }

  setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void {
    this.enc.setViewport({ originX: x, originY: y, width, height, znear: minDepth, zfar: maxDepth });
  }

  setScissorRect(x: number, y: number, width: number, height: number): void {
    // One rectangle for all of them: a renderer clips at almost every draw, and Metal copies what is in it.
    metalScissor.x = x;
    metalScissor.y = y;
    metalScissor.width = width;
    metalScissor.height = height;
    this.enc.setScissorRect(metalScissor);
  }

  setBlendConstant(color: GPUColor): void {
    this.enc.setBlendColorRedGreenBlueAlpha(color.r, color.g, color.b, color.a);
  }

  flush(): void {
    const p = this.pipeline;
    check(p !== null, "no render pipeline is set");
    const pipeline = p as MetalRenderPipeline;
    for (let g = 0; g < pipeline.layout.bindGroupLayouts.length; g++) {
      if (!this.dirtyGroups[g]) continue;
      const bg = this.bindGroups[g];
      if (bg === null || bg === undefined) throw gpuError("bind group " + g + " is not set");
      this.applyGroup(pipeline, g, bg);
      this.dirtyGroups[g] = false;
    }
    for (let i = 0; i < pipeline.vertexBufferCount; i++) {
      if (!this.vertexBufferSet[i]) throw gpuError("vertex buffer slot " + i + " is not set");
    }
  }

  applyGroup(pipeline: MetalRenderPipeline, group: number, bg: MetalBindGroup): void {
    const offsets = this.dynamicOffsets[group]!;
    let dynIndex = 0;
    const sorted = pipeline.layout.slots;
    for (let i = 0; i < sorted.length; i++) {
      const s = sorted[i]!;
      if (s.group !== group) continue;
      let bound: BoundEntry | null = null;
      for (let k = 0; k < bg.entries.length; k++) if (bg.entries[k]!.binding === s.binding) bound = bg.entries[k]!;
      if (bound === null) throw gpuError("bind group " + group + " has no binding " + s.binding);
      const b = bound;
      const vertex = (s.visibility & STAGE_VERTEX) !== 0;
      const fragment = (s.visibility & STAGE_FRAGMENT) !== 0;
      if (s.kind === 0) {
        let offset = b.offset;
        if (s.hasDynamicOffset) {
          if (dynIndex >= offsets.length) throw gpuError("bind group " + group + " needs " + (dynIndex + 1) + " dynamic offsets");
          offset += offsets[dynIndex]!;
          dynIndex++;
        }
        if (vertex) this.enc.setVertexBufferOffsetAtIndex(b.buffer!.handle, offset, s.slot);
        if (fragment) this.enc.setFragmentBufferOffsetAtIndex(b.buffer!.handle, offset, s.slot);
      } else if (s.kind === 1) {
        if (vertex) this.enc.setVertexTextureAtIndex(b.textureView!.handle, s.slot);
        if (fragment) this.enc.setFragmentTextureAtIndex(b.textureView!.handle, s.slot);
      } else {
        if (vertex) this.enc.setVertexSamplerStateAtIndex(b.sampler!.handle, s.slot);
        if (fragment) this.enc.setFragmentSamplerStateAtIndex(b.sampler!.handle, s.slot);
      }
    }
  }

  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void {
    check(!this.ended, "render pass has ended");
    this.flush();
    const pipeline = this.pipeline as MetalRenderPipeline;
    this.enc.drawPrimitivesVertexStartVertexCountInstanceCountBaseInstance(
      primitiveType(pipeline.topology),
      firstVertex === undefined ? 0 : firstVertex,
      vertexCount,
      instanceCount === undefined ? 1 : instanceCount,
      firstInstance === undefined ? 0 : firstInstance,
    );
  }

  drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void {
    check(!this.ended, "render pass has ended");
    check(this.indexBuffer !== null, "no index buffer is set");
    this.flush();
    const pipeline = this.pipeline as MetalRenderPipeline;
    const buffer = this.indexBuffer as MetalBuffer;
    this.enc.drawIndexedPrimitivesIndexCountIndexTypeIndexBufferIndexBufferOffsetInstanceCountBaseVertexBaseInstance(
      primitiveType(pipeline.topology),
      indexCount,
      this.indexFormat === "uint16" ? MTLIndexTypeUInt16 : MTLIndexTypeUInt32,
      buffer.handle,
      this.indexOffset + (firstIndex === undefined ? 0 : firstIndex) * indexSize(this.indexFormat),
      instanceCount === undefined ? 1 : instanceCount,
      baseVertex === undefined ? 0 : baseVertex,
      firstInstance === undefined ? 0 : firstInstance,
    );
  }

  end(): void {
    check(!this.ended, "render pass has already ended");
    this.ended = true;
    this.enc.endEncoding();
    this.enc.nativeRelease();
  }
}

export class MetalCommandEncoder {
  label: string;
  device: MetalDevice;
  commandBuffer: MTLCommandBuffer;
  drawables: CAMetalDrawable[];
  finished: boolean;

  constructor(device: MetalDevice, descriptor?: GPUObjectDescriptorBase) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.device = device;
    this.commandBuffer = metalMade(device.queue.handle.commandBuffer(), "could not create a command buffer");
    this.drawables = [];
    this.finished = false;
  }

  beginRenderPass(descriptor: GPURenderPassDescriptor): MetalRenderPassEncoder {
    check(!this.finished, "command encoder is finished");
    check(descriptor.colorAttachments.length > 0, "a render pass needs at least one color attachment");
    const pass = MTLRenderPassDescriptor.new();
    const attachments = pass.colorAttachments;
    for (let i = 0; i < descriptor.colorAttachments.length; i++) {
      const a = descriptor.colorAttachments[i]!;
      const view = textureViewOf(a.view);
      const att = attachments.objectAtIndexedSubscript(i);
      att.texture = view.handle;
      att.loadAction = a.loadOp === "clear" ? MTLLoadActionClear : MTLLoadActionLoad;
      att.storeAction = a.storeOp === "store" ? MTLStoreActionStore : MTLStoreActionDontCare;
      const c = a.clearValue;
      if (c !== undefined) att.clearColor = { red: c.r, green: c.g, blue: c.b, alpha: c.a };
      const drawable = view.texture.drawable;
      if (drawable !== null && this.drawables.indexOf(drawable) < 0) this.drawables.push(drawable);
    }
    return new MetalRenderPassEncoder(this, metalMade(this.commandBuffer.renderCommandEncoderWithDescriptor(pass), "could not begin a render pass"));
  }

  // One copy, in an encoder of its own.
  copy(work: (blit: MTLBlitCommandEncoder) => void): void {
    const blit = metalMade(this.commandBuffer.blitCommandEncoder(), "could not begin a copy");
    work(blit);
    blit.endEncoding();
    blit.nativeRelease();
  }

  copyBufferToBuffer(source: MetalBuffer, sourceOffset: number, destination: MetalBuffer, destinationOffset: number, size: number): void {
    check(!this.finished, "command encoder is finished");
    check((source.usage & 4) !== 0, "copy source buffer lacks COPY_SRC usage");
    check((destination.usage & 8) !== 0, "copy destination buffer lacks COPY_DST usage");
    check(size % 4 === 0 && sourceOffset % 4 === 0 && destinationOffset % 4 === 0, "buffer copies must be 4-byte aligned");
    this.copy((blit) => blit.copyFromBufferSourceOffsetToBufferDestinationOffsetSize(source.handle, sourceOffset, destination.handle, destinationOffset, size));
  }

  copyTextureToBuffer(source: GPUImageCopyTexture, destination: GPUImageCopyBuffer, copySize: GPUExtent3D): void {
    check(!this.finished, "command encoder is finished");
    const tex = textureOf(source.texture);
    const buf = bufferOf(destination.buffer);
    check((tex.usage & 1) !== 0, "copy source texture lacks COPY_SRC usage");
    check((buf.usage & 8) !== 0, "copy destination buffer lacks COPY_DST usage");
    const bpt = bytesPerTexel(tex.format);
    const w = extentWidth(copySize);
    const h = extentHeight(copySize);
    check(destination.bytesPerRow % 256 === 0, "bytesPerRow must be a multiple of 256 for texture-to-buffer copies");
    check(destination.bytesPerRow >= w * bpt, "bytesPerRow is smaller than one row of texels");
    const rows = destination.rowsPerImage === undefined ? h : destination.rowsPerImage;
    this.copy((blit) => blit.copyFromTextureSourceSliceSourceLevelSourceOriginSourceSizeToBufferDestinationOffsetDestinationBytesPerRowDestinationBytesPerImage(
      tex.handle,
      0,
      source.mipLevel === undefined ? 0 : source.mipLevel,
      metalOriginOf(source),
      metalSizeOf(copySize),
      buf.handle,
      destination.offset === undefined ? 0 : destination.offset,
      destination.bytesPerRow,
      destination.bytesPerRow * rows,
    ));
  }

  copyBufferToTexture(source: GPUImageCopyBuffer, destination: GPUImageCopyTexture, copySize: GPUExtent3D): void {
    check(!this.finished, "command encoder is finished");
    const tex = textureOf(destination.texture);
    const buf = bufferOf(source.buffer);
    check((tex.usage & 2) !== 0, "copy destination texture lacks COPY_DST usage");
    check((buf.usage & 4) !== 0, "copy source buffer lacks COPY_SRC usage");
    const bpt = bytesPerTexel(tex.format);
    const w = extentWidth(copySize);
    const h = extentHeight(copySize);
    check(source.bytesPerRow >= w * bpt, "bytesPerRow is smaller than one row of texels");
    const rows = source.rowsPerImage === undefined ? h : source.rowsPerImage;
    this.copy((blit) => blit.copyFromBufferSourceOffsetSourceBytesPerRowSourceBytesPerImageSourceSizeToTextureDestinationSliceDestinationLevelDestinationOrigin(
      buf.handle,
      source.offset === undefined ? 0 : source.offset,
      source.bytesPerRow,
      source.bytesPerRow * rows,
      metalSizeOf(copySize),
      tex.handle,
      0,
      destination.mipLevel === undefined ? 0 : destination.mipLevel,
      metalOriginOf(destination),
    ));
  }

  finish(): MetalCommandBuffer {
    check(!this.finished, "command encoder is already finished");
    this.finished = true;
    return new MetalCommandBuffer(this.commandBuffer, this.drawables);
  }
}

// ---- queue ------------------------------------------------------------------------------------------------

export class MetalQueue {
  label: string;
  handle: MTLCommandQueue;
  device: MetalDevice;
  // The submission the GPU may still be working on. Whoever reads or writes memory it uses waits for it first.
  pending: MetalCommandBuffer | null;

  constructor(device: MetalDevice, handle: MTLCommandQueue) {
    this.label = "";
    this.device = device;
    this.handle = handle;
    this.pending = null;
  }

  // Waits for the submission in flight, if any. Cheap when nothing is pending.
  completePending(): void {
    const cb = this.pending;
    if (cb === null) return;
    this.pending = null;
    cb.handle.waitUntilCompleted();
    const failed = cb.handle.status === MTLCommandBufferStatusError;
    const reason = failed ? cb.handle.error : null;
    cb.handle.nativeRelease();
    if (failed) throw gpuError("command buffer failed: " + (reason === null ? "unknown error" : reason.localizedDescription));
  }

  submit(commandBuffers: MetalCommandBuffer[]): void {
    for (let i = 0; i < commandBuffers.length; i++) {
      const cb = commandBuffers[i]!;
      check(!cb.submitted, "a command buffer can only be submitted once");
      cb.submitted = true;
      // A layer whose owner changes its size together with its picture shows only what is presented inside the transaction, by
      // the drawable itself. A picture that the command buffer presents then never gets to the screen.
      let withLayer = false;
      for (const drawable of cb.drawables) if (drawable.layer.presentsWithTransaction) withLayer = true;
      if (!withLayer) for (const drawable of cb.drawables) cb.handle.presentDrawable(drawable);
      this.completePending();
      cb.handle.commit();
      if (withLayer) cb.handle.waitUntilScheduled();
      for (const drawable of cb.drawables) {
        if (withLayer) drawable.present();
        drawable.nativeRelease();
      }
      this.pending = cb;
    }
  }

  writeBuffer(
    buffer: MetalBuffer,
    bufferOffset: number,
    data: ArrayBuffer | Float32Array | Uint32Array | Int32Array | Uint8Array | Uint16Array,
    dataOffset?: number,
    size?: number,
  ): void {
    check((buffer.usage & 8) !== 0, "buffer lacks COPY_DST usage");
    this.completePending();
    const start = dataOffset === undefined ? 0 : dataOffset;
    if (data instanceof Float32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeF32(buffer.contents, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Uint32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU32(buffer.contents, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Int32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeI32(buffer.contents, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Uint16Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 2 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU16(buffer.contents, bufferOffset + i * 2, data[start + i]!);
    } else if (data instanceof Uint8Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(buffer.contents, bufferOffset + i, data[start + i]!);
    } else {
      const bytes = new Uint8Array(data as ArrayBuffer);
      const count = size === undefined ? bytes.length - start : size;
      check(bufferOffset + count <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(buffer.contents, bufferOffset + i, bytes[start + i]!);
    }
  }

  // Copies `size` bytes from native memory at `src` into the buffer (no per-element loop).
  writeBufferFromPointer(buffer: MetalBuffer, bufferOffset: number, src: ptr, size: number): void {
    check((buffer.usage & 8) !== 0, "buffer lacks COPY_DST usage");
    check(bufferOffset + size <= buffer.size, "writeBuffer exceeds the buffer size");
    this.completePending();
    mem.copy(mem.addr(buffer.contents) + bufferOffset, src, size);
  }

  writeTexture(destination: GPUImageCopyTexture, data: ArrayBuffer | Uint8Array, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
    const staging = metalRoom(bytes.length > 0 ? bytes.length : 1);
    for (let i = 0; i < bytes.length; i++) mem.writeU8(staging, i, bytes[i]!);
    this.writeTextureFromPointer(destination, staging, dataLayout, size);
    metalRoomEnd(staging);
  }

  writeTextureFromPointer(destination: GPUImageCopyTexture, src: ptr, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const tex = textureOf(destination.texture);
    check((tex.usage & 2) !== 0, "texture lacks COPY_DST usage");
    this.completePending();
    const offset = dataLayout.offset === undefined ? 0 : dataLayout.offset;
    const rows = dataLayout.rowsPerImage === undefined ? extentHeight(size) : dataLayout.rowsPerImage;
    tex.handle.replaceRegionMipmapLevelSliceWithBytesBytesPerRowBytesPerImage(
      { origin: metalOriginOf(destination), size: metalSizeOf(size) },
      destination.mipLevel === undefined ? 0 : destination.mipLevel,
      0,
      mem.addr(src) + offset,
      dataLayout.bytesPerRow,
      extentDepth(size) > 1 ? dataLayout.bytesPerRow * rows : 0,
    );
  }

  onSubmittedWorkDone(): Promise<void> {
    this.completePending();
    return Promise.resolve();
  }
}

// ---- device ------------------------------------------------------------------------------------------------

export class MetalDevice {
  static shared: MetalDevice | null = null;
  label: string;
  handle: MTLDevice;
  queue: MetalQueue;
  destroyed: boolean;
  name: string;

  constructor(handle: MTLDevice) {
    this.label = "";
    this.handle = handle;
    this.destroyed = false;
    this.name = handle.name;
    this.queue = new MetalQueue(this, metalMade(handle.newCommandQueue(), "could not create a command queue"));
    MetalDevice.shared = this;
  }

  createBuffer(descriptor: GPUBufferDescriptor): MetalBuffer {
    return new MetalBuffer(this, descriptor);
  }

  createTexture(descriptor: GPUTextureDescriptor): MetalTexture {
    return new MetalTexture(this, descriptor, null);
  }

  createSampler(descriptor?: GPUSamplerDescriptor): MetalSampler {
    return new MetalSampler(this, descriptor);
  }

  createShaderModule(descriptor: GPUShaderModuleDescriptor): MetalShaderModule {
    return new MetalShaderModule(descriptor);
  }

  createBindGroupLayout(descriptor: GPUBindGroupLayoutDescriptor): MetalBindGroupLayout {
    return new MetalBindGroupLayout(descriptor);
  }

  createPipelineLayout(descriptor: GPUPipelineLayoutDescriptor): MetalPipelineLayout {
    const layouts: MetalBindGroupLayout[] = [];
    for (let i = 0; i < descriptor.bindGroupLayouts.length; i++) layouts.push(bindGroupLayoutOf(descriptor.bindGroupLayouts[i]!));
    return new MetalPipelineLayout(layouts, descriptor.label === undefined ? "" : descriptor.label);
  }

  createBindGroup(descriptor: GPUBindGroupDescriptor): MetalBindGroup {
    return new MetalBindGroup(descriptor);
  }

  createRenderPipeline(descriptor: GPURenderPipelineDescriptor): MetalRenderPipeline {
    return new MetalRenderPipeline(this, descriptor);
  }

  createCommandEncoder(descriptor?: GPUObjectDescriptorBase): MetalCommandEncoder {
    return new MetalCommandEncoder(this, descriptor);
  }

  createSurface(layer: ptr): MetalSurface {
    return new MetalSurface(this, CAMetalLayer.fromPointer(layer));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.queue.handle.nativeRelease();
    this.handle.nativeRelease();
  }
}

// A presentation surface over a CAMetalLayer. `getCurrentTexture()` takes the next
// drawable; submitting a command buffer that renders into it presents it.
export class MetalSurface {
  device: MetalDevice;
  layer: CAMetalLayer;
  format: GPUTextureFormat;
  width: number;
  height: number;
  usage: number;
  configured: boolean;
  // Size of the last drawable handed out (0 before the first).
  actualWidth: number;
  actualHeight: number;
  // The last texture handed out: it expires when the next one is asked for.
  current: MetalTexture | null;

  constructor(device: MetalDevice, layer: CAMetalLayer) {
    this.current = null;
    this.device = device;
    this.layer = layer;
    this.actualWidth = 0;
    this.actualHeight = 0;
    this.format = "bgra8unorm";
    this.width = 0;
    this.height = 0;
    this.usage = 0x10;
    this.configured = false;
  }

  // CAMetalLayer accepts bgra8unorm, bgra8unorm-srgb and rgba16float. With COPY_SRC in
  // `usage` the drawable stays readable (framebufferOnly off).
  configure(format: GPUTextureFormat, width: number, height: number, usage: number, alphaMode: GPUCanvasAlphaMode = "opaque"): void {
    check(format === "bgra8unorm" || format === "bgra8unorm-srgb" || format === "rgba16float", "a Metal surface cannot use the format '" + format + "'");
    check(width > 0 && height > 0, "surface size must be greater than 0");
    this.format = format;
    this.width = width;
    this.height = height;
    this.usage = usage;
    this.layer.device = this.device.handle;
    this.layer.pixelFormat = pixelFormat(format);
    this.layer.framebufferOnly = (usage & 0x1) === 0;
    this.layer.opaque = alphaMode === "opaque";
    this.layer.drawableSize = { width, height };
    this.configured = true;
  }

  getCurrentTexture(): MetalTexture {
    return metalMade(this.nextTexture(), "the surface has no drawable available");
  }
  // The same, or null when the layer has none to give: the system waits up to a second for one of the pictures it lent to come back
  // (another space, a sleeping display, a GPU that is behind). What a window does then is to leave that frame.
  nextTexture(): MetalTexture | null {
    check(this.configured, "the surface is not configured");
    const before = this.current;
    if (before !== null) before.destroy();
    this.current = null;
    const drawable = this.layer.nextDrawable();
    if (drawable === null) return null;
    const handle = drawable.texture;
    // The layer may hand out a drawable of another size than the one configured (a view that
    // resizes its own drawable): the texture reports what the GPU really has.
    const realWidth = handle.width;
    const realHeight = handle.height;
    this.actualWidth = realWidth;
    this.actualHeight = realHeight;
    const t = new MetalTexture(this.device, { size: { width: realWidth, height: realHeight }, format: this.format, usage: this.usage }, handle);
    t.drawable = drawable;
    this.current = t;
    return t;
  }
}

// A CAMetalLayer that is not attached to a window (tools and tests render into it). An address keeps nothing alive: the layer stays here.
const looseLayers: CAMetalLayer[] = [];
export function createMetalLayer(): ptr {
  const layer = CAMetalLayer.new();
  looseLayers.push(layer);
  return layer.nativeReference;
}

export class MetalAdapter {
  name: string;

  constructor(name: string) {
    this.name = name;
  }

  async requestDevice(): Promise<MetalDevice> {
    return new MetalDevice(metalMade(MTLCreateSystemDefaultDevice(), "no Metal device is available"));
  }
}

// Synchronous device creation for hosts that cannot wait on a Promise (a dylib called
// from native code has no event-loop turn to resolve one). Null when there is no GPU.
export function createMetalDeviceSync(): MetalDevice | null {
  if (MetalDevice.shared !== null) return MetalDevice.shared;
  const handle = MTLCreateSystemDefaultDevice();
  return handle === null ? null : new MetalDevice(handle);
}

export async function requestAdapter(): Promise<MetalAdapter | null> {
  const handle = MTLCreateSystemDefaultDevice();
  return handle === null ? null : new MetalAdapter(handle.name);
}
