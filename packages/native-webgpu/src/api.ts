// WebGPU API surface (subset) as TypeScript types and constants.
//
// Where the W3C IDL uses a union of object types (`GPUExtent3D = sequence |
// dict`, `GPUColor`, `GPUBindingResource` with a plain `{ buffer }` form), this
// surface keeps ONE form: ntsc gives an object literal written in a union-typed
// context no typed layout (see docs: KNOWN_ISSUES, ntsc-union-literal-untyped-layout).
// Extents, origins and colors are dictionaries; a buffer binding is built with
// `bufferBinding(buffer, offset?, size?)`.

export const GPUBufferUsage = {
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
};

export const GPUTextureUsage = {
  COPY_SRC: 0x01,
  COPY_DST: 0x02,
  TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08,
  RENDER_ATTACHMENT: 0x10,
};

export const GPUShaderStage = {
  VERTEX: 0x1,
  FRAGMENT: 0x2,
  COMPUTE: 0x4,
};

export const GPUColorWrite = {
  RED: 0x1,
  GREEN: 0x2,
  BLUE: 0x4,
  ALPHA: 0x8,
  ALL: 0xf,
};

export const GPUMapMode = {
  READ: 0x1,
  WRITE: 0x2,
};

export type GPUTextureFormat =
  | "r8unorm"
  | "rg8unorm"
  | "rgba8unorm"
  | "rgba8unorm-srgb"
  | "bgra8unorm"
  | "bgra8unorm-srgb"
  | "r8uint"
  | "r8sint"
  | "rgba8uint"
  | "rgba8sint"
  | "r16float"
  | "rg16float"
  | "rgba16float"
  | "r32float"
  | "rg32float"
  | "rgba32float"
  | "r32uint"
  | "r32sint"
  | "depth16unorm"
  | "depth32float"
  | "stencil8"
  | "depth32float-stencil8";

export type GPUTextureDimension = "1d" | "2d" | "3d";
export type GPUTextureViewDimension = "1d" | "2d" | "2d-array" | "cube" | "cube-array" | "3d";
export type GPUTextureAspect = "all" | "stencil-only" | "depth-only";
export type GPUAddressMode = "clamp-to-edge" | "repeat" | "mirror-repeat";
export type GPUFilterMode = "nearest" | "linear";
export type GPUCompareFunction = "never" | "less" | "equal" | "less-equal" | "greater" | "not-equal" | "greater-equal" | "always";
export type GPUPrimitiveTopology = "point-list" | "line-list" | "line-strip" | "triangle-list" | "triangle-strip";
export type GPUCullMode = "none" | "front" | "back";
export type GPUFrontFace = "ccw" | "cw";
export type GPUIndexFormat = "uint16" | "uint32";
export type GPUVertexStepMode = "vertex" | "instance";
export type GPULoadOp = "load" | "clear";
export type GPUStoreOp = "store" | "discard";
export type GPUBlendFactor =
  | "zero"
  | "one"
  | "src"
  | "one-minus-src"
  | "src-alpha"
  | "one-minus-src-alpha"
  | "dst"
  | "one-minus-dst"
  | "dst-alpha"
  | "one-minus-dst-alpha"
  | "src-alpha-saturated"
  | "constant"
  | "one-minus-constant";
export type GPUBlendOperation = "add" | "subtract" | "reverse-subtract" | "min" | "max";
export type GPUVertexFormat =
  | "uint8x2"
  | "uint8x4"
  | "sint8x2"
  | "sint8x4"
  | "unorm8x2"
  | "unorm8x4"
  | "snorm8x2"
  | "snorm8x4"
  | "uint16x2"
  | "uint16x4"
  | "sint16x2"
  | "sint16x4"
  | "unorm16x2"
  | "unorm16x4"
  | "snorm16x2"
  | "snorm16x4"
  | "float16x2"
  | "float16x4"
  | "float32"
  | "float32x2"
  | "float32x3"
  | "float32x4"
  | "uint32"
  | "uint32x2"
  | "uint32x3"
  | "uint32x4"
  | "sint32"
  | "sint32x2"
  | "sint32x3"
  | "sint32x4"
  | "unorm8x4-bgra";
export type GPUBufferBindingType = "uniform" | "storage" | "read-only-storage";
export type GPUSamplerBindingType = "filtering" | "non-filtering" | "comparison";
export type GPUTextureSampleType = "float" | "unfilterable-float" | "depth" | "sint" | "uint";

// ---- dictionaries -----------------------------------------------------------------

export interface GPUExtent3D {
  width: number;
  height?: number;
  depthOrArrayLayers?: number;
}

export interface GPUOrigin3D {
  x?: number;
  y?: number;
  z?: number;
}

export interface GPUColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface GPUBufferDescriptor {
  size: number;
  usage: number;
  mappedAtCreation?: boolean;
  label?: string;
}

export interface GPUTextureDescriptor {
  size: GPUExtent3D;
  format: GPUTextureFormat;
  usage: number;
  mipLevelCount?: number;
  sampleCount?: number;
  dimension?: GPUTextureDimension;
  label?: string;
}

export interface GPUTextureViewDescriptor {
  format?: GPUTextureFormat;
  dimension?: GPUTextureViewDimension;
  aspect?: GPUTextureAspect;
  baseMipLevel?: number;
  mipLevelCount?: number;
  baseArrayLayer?: number;
  arrayLayerCount?: number;
  label?: string;
}

export interface GPUSamplerDescriptor {
  addressModeU?: GPUAddressMode;
  addressModeV?: GPUAddressMode;
  addressModeW?: GPUAddressMode;
  magFilter?: GPUFilterMode;
  minFilter?: GPUFilterMode;
  mipmapFilter?: GPUFilterMode;
  lodMinClamp?: number;
  lodMaxClamp?: number;
  compare?: GPUCompareFunction;
  maxAnisotropy?: number;
  label?: string;
}

export interface GPUShaderModuleDescriptor {
  code: string;
  label?: string;
}

export interface GPUBufferBindingLayout {
  type?: GPUBufferBindingType;
  hasDynamicOffset?: boolean;
  minBindingSize?: number;
}
export interface GPUSamplerBindingLayout {
  type?: GPUSamplerBindingType;
}
export interface GPUTextureBindingLayout {
  sampleType?: GPUTextureSampleType;
  viewDimension?: GPUTextureViewDimension;
  multisampled?: boolean;
}

export interface GPUBindGroupLayoutEntry {
  binding: number;
  visibility: number;
  buffer?: GPUBufferBindingLayout;
  sampler?: GPUSamplerBindingLayout;
  texture?: GPUTextureBindingLayout;
}

export interface GPUBindGroupLayoutDescriptor {
  entries: GPUBindGroupLayoutEntry[];
  label?: string;
}

export interface GPUPipelineLayoutDescriptor {
  bindGroupLayouts: GPUBindGroupLayout[];
  label?: string;
}

export interface GPUBufferBinding {
  buffer: GPUBuffer;
  offset?: number;
  size?: number;
}

export function bufferBinding(buffer: GPUBuffer, offset?: number, size?: number): GPUBufferBinding {
  const b: GPUBufferBinding = { buffer, offset, size };
  return b;
}

export type GPUBindingResource = GPUSampler | GPUTextureView | GPUBufferBinding;

export interface GPUBindGroupEntry {
  binding: number;
  resource: GPUBindingResource;
}

export interface GPUBindGroupDescriptor {
  layout: GPUBindGroupLayout;
  entries: GPUBindGroupEntry[];
  label?: string;
}

export interface GPUVertexAttribute {
  format: GPUVertexFormat;
  offset: number;
  shaderLocation: number;
}

export interface GPUVertexBufferLayout {
  arrayStride: number;
  stepMode?: GPUVertexStepMode;
  attributes: GPUVertexAttribute[];
}

export interface GPUVertexState {
  module: GPUShaderModule;
  entryPoint?: string;
  buffers?: GPUVertexBufferLayout[];
}

export interface GPUBlendComponent {
  operation?: GPUBlendOperation;
  srcFactor?: GPUBlendFactor;
  dstFactor?: GPUBlendFactor;
}

export interface GPUBlendState {
  color: GPUBlendComponent;
  alpha: GPUBlendComponent;
}

export interface GPUColorTargetState {
  format: GPUTextureFormat;
  blend?: GPUBlendState;
  writeMask?: number;
}

export interface GPUFragmentState {
  module: GPUShaderModule;
  entryPoint?: string;
  targets: GPUColorTargetState[];
}

export interface GPUPrimitiveState {
  topology?: GPUPrimitiveTopology;
  cullMode?: GPUCullMode;
  frontFace?: GPUFrontFace;
}

export interface GPURenderPipelineDescriptor {
  layout: GPUPipelineLayout | "auto";
  vertex: GPUVertexState;
  fragment?: GPUFragmentState;
  primitive?: GPUPrimitiveState;
  label?: string;
}

export interface GPURenderPassColorAttachment {
  view: GPUTextureView;
  clearValue?: GPUColor;
  loadOp: GPULoadOp;
  storeOp: GPUStoreOp;
}

export interface GPURenderPassDescriptor {
  colorAttachments: GPURenderPassColorAttachment[];
  label?: string;
}

export interface GPUImageCopyTexture {
  texture: GPUTexture;
  mipLevel?: number;
  origin?: GPUOrigin3D;
}

export interface GPUImageCopyBuffer {
  buffer: GPUBuffer;
  offset?: number;
  bytesPerRow: number;
  rowsPerImage?: number;
}

export interface GPUImageDataLayout {
  offset?: number;
  bytesPerRow: number;
  rowsPerImage?: number;
}

// ---- object interfaces ----------------------------------------------------------------
//
// The concrete classes live in the backend (metal/). These are the shapes callers
// program against.

export interface GPUObjectBase {
  label: string;
}

export interface GPUBuffer extends GPUObjectBase {
  readonly size: number;
  readonly usage: number;
  mapAsync(mode: number, offset?: number, size?: number): Promise<void>;
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

export interface GPUTexture extends GPUObjectBase {
  readonly width: number;
  readonly height: number;
  readonly depthOrArrayLayers: number;
  readonly mipLevelCount: number;
  readonly sampleCount: number;
  readonly dimension: GPUTextureDimension;
  readonly format: GPUTextureFormat;
  readonly usage: number;
  createView(descriptor?: GPUTextureViewDescriptor): GPUTextureView;
  destroy(): void;
}

export interface GPUTextureView extends GPUObjectBase {
  readonly texture: GPUTexture;
}

export interface GPUSampler extends GPUObjectBase {}

export interface GPUShaderModule extends GPUObjectBase {}

export interface GPUBindGroupLayout extends GPUObjectBase {}

export interface GPUPipelineLayout extends GPUObjectBase {}

export interface GPUBindGroup extends GPUObjectBase {}

export interface GPURenderPipeline extends GPUObjectBase {
  getBindGroupLayout(index: number): GPUBindGroupLayout;
}

export interface GPUCommandBuffer extends GPUObjectBase {}

export interface GPURenderPassEncoder extends GPUObjectBase {
  setPipeline(pipeline: GPURenderPipeline): void;
  setBindGroup(index: number, bindGroup: GPUBindGroup, dynamicOffsets?: number[]): void;
  setVertexBuffer(slot: number, buffer: GPUBuffer, offset?: number, size?: number): void;
  setIndexBuffer(buffer: GPUBuffer, format: GPUIndexFormat, offset?: number, size?: number): void;
  setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void;
  setScissorRect(x: number, y: number, width: number, height: number): void;
  setBlendConstant(color: GPUColor): void;
  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void;
  drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void;
  end(): void;
}

export interface GPUCommandEncoder extends GPUObjectBase {
  beginRenderPass(descriptor: GPURenderPassDescriptor): GPURenderPassEncoder;
  copyBufferToBuffer(source: GPUBuffer, sourceOffset: number, destination: GPUBuffer, destinationOffset: number, size: number): void;
  copyTextureToBuffer(source: GPUImageCopyTexture, destination: GPUImageCopyBuffer, copySize: GPUExtent3D): void;
  copyBufferToTexture(source: GPUImageCopyBuffer, destination: GPUImageCopyTexture, copySize: GPUExtent3D): void;
  finish(): GPUCommandBuffer;
}

export interface GPUQueue extends GPUObjectBase {
  submit(commandBuffers: GPUCommandBuffer[]): void;
  writeBuffer(buffer: GPUBuffer, bufferOffset: number, data: ArrayBuffer | Float32Array | Uint32Array | Int32Array | Uint8Array | Uint16Array, dataOffset?: number, size?: number): void;
  writeTexture(destination: GPUImageCopyTexture, data: ArrayBuffer | Uint8Array, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void;
  // Extensions (not in the W3C API): upload from native memory without a per-element copy.
  writeBufferFromPointer(buffer: GPUBuffer, bufferOffset: number, source: number, size: number): void;
  writeTextureFromPointer(destination: GPUImageCopyTexture, source: number, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void;
  onSubmittedWorkDone(): Promise<void>;
}

export type GPUCanvasAlphaMode = "opaque" | "premultiplied";
// Extension (not in the W3C API): a presentation surface over a native window handle
// (a CAMetalLayer on macOS, an ANativeWindow on Android). `getCurrentTexture()` takes the next
// image; submitting a command buffer that rendered into it presents it.
export interface GPUSurface {
  // Size of the last texture handed out (0 before the first): what the GPU really has.
  readonly actualWidth: number;
  readonly actualHeight: number;
  // "premultiplied": what is under the surface is seen where it is not opaque. Its colors are multiplied by the alpha.
  configure(format: GPUTextureFormat, width: number, height: number, usage: number, alphaMode?: GPUCanvasAlphaMode): void;
  getCurrentTexture(): GPUTexture;
}

export interface GPUDevice extends GPUObjectBase {
  readonly queue: GPUQueue;
  createBuffer(descriptor: GPUBufferDescriptor): GPUBuffer;
  createTexture(descriptor: GPUTextureDescriptor): GPUTexture;
  createSampler(descriptor?: GPUSamplerDescriptor): GPUSampler;
  createShaderModule(descriptor: GPUShaderModuleDescriptor): GPUShaderModule;
  createBindGroupLayout(descriptor: GPUBindGroupLayoutDescriptor): GPUBindGroupLayout;
  createPipelineLayout(descriptor: GPUPipelineLayoutDescriptor): GPUPipelineLayout;
  createBindGroup(descriptor: GPUBindGroupDescriptor): GPUBindGroup;
  createRenderPipeline(descriptor: GPURenderPipelineDescriptor): GPURenderPipeline;
  createCommandEncoder(descriptor?: GPUObjectDescriptorBase): GPUCommandEncoder;
  createSurface(nativeHandle: number): GPUSurface;
  destroy(): void;
}

export interface GPUObjectDescriptorBase {
  label?: string;
}

export interface GPUAdapter {
  // Extension: the GPU's name as the driver reports it.
  readonly name: string;
  requestDevice(): Promise<GPUDevice>;
}

export interface GPU {
  requestAdapter(): Promise<GPUAdapter | null>;
}
