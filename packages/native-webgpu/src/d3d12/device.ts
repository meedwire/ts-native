// WebGPU on Direct3D 12 (Windows), written in TS and compiled by ntsc. The WGSL translator (src/wgsl) produces HLSL
// (SM 5.1), `D3DCompile` turns it into DXBC at pipeline creation (cached by source), and Direct3D 12 / DXGI are called
// through native:ffi (d3d.ts). No C anywhere.
//
// Same simplifications as the Metal and Vulkan backends (see WEBGPU_BACKEND.md):
//  - validation failures throw an Error synchronously (no error scopes yet);
//  - `queue.submit` returns once the GPU has the work; whatever the CPU does next that the GPU could still touch
//    (a buffer write, a map, a destroy, the next submit) first calls `completePending`.
//  - a texture write is recorded in a list of the queue and goes to the GPU with the next submit, before it: the letters of a screen
//    are hundreds of writes, and a round trip each took longer than drawing them (see `stageRoom`).
// Direct3D 12 specifics:
//  - buffers live in UPLOAD heaps (CPU-written, GPU-read) or, with MAP_READ, in READBACK heaps (the only GPU copy
//    destination); a GPU copy into any other buffer is refused with an explicit error;
//  - resource states are tracked per texture at record time; every use moves the texture from the state it is in to
//    the one it needs (barriers are legal inside a pass, so a sampled texture is moved at the draw that binds it);
//  - descriptors are NOT stored per bind group: each command encoder owns a pair of shader-visible heaps (CBV/SRV and
//    sampler) that are filled at the first draw that uses a bind group and recycled when the submission completes, so
//    bind groups that die with the frame cost nothing;
//  - the root signature is derived from the bind group layouts: per group one descriptor table for the buffers and
//    textures, one for the samplers, and one root CBV per uniform with a dynamic offset (so a dynamic offset is just
//    a different GPU address). HLSL registers are `b|t|s<binding>, space<group>`, the WGSL address itself;
//  - clip space, framebuffer origin and depth range are the WebGPU ones: no viewport flip (unlike Vulkan).
import { mem } from "native:mem";
import {
  DXGI_ADAPTER_DESC1_DESCRIPTION,
  DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS,
  DXGI_ADAPTER_DESC1_FLAGS,
  DXGI_ADAPTER_DESC1_SIZE,
  DXGI_ERROR_NOT_FOUND,
  dxgiAdapterGetDesc1Into,
  dxgiCreateFactory,
  dxgiEnumAdapters1,
  dxgiRelease,
} from "@meedwire/native-win32/dxgi";
import { win32PagesAlloc, win32PagesFree } from "@meedwire/native-win32/memory";
import {
  d3AllocatorReset,
  d3BlobPointer,
  d3BlobSize,
  d3CloseEvent,
  d3Compile,
  d3ComQueryInterface,
  d3ComRelease,
  d3CreateDevice,
  d3DebugEnable,
  d3DeviceCopyDescriptorsSimple,
  d3DeviceCreateCbv,
  d3DeviceCreateCommandAllocator,
  d3DeviceCreateCommandList,
  d3DeviceCreateCommandQueue,
  d3DeviceCreateCommittedResource,
  d3DeviceCreateDescriptorHeap,
  d3DeviceCreateFence,
  d3DeviceCreateGraphicsPipelineState,
  d3DeviceCreateRootSignature,
  d3DeviceCreateRtv,
  d3DeviceCreateSampler,
  d3DeviceCreateSrv,
  d3DeviceDescriptorIncrement,
  d3DeviceRemovedReason,
  d3Environment,
  d3CompositionCommit,
  d3CompositionCreateDevice,
  d3CompositionCreateVisual,
  d3CompositionSetContent,
  d3CompositionSetRoot,
  d3CompositionTargetForWindow,
  d3FactoryCreateSwapChainForComposition,
  d3FactoryCreateSwapChainForHwnd,
  d3FenceCompleted,
  d3FenceSetEvent,
  d3GetDebugInterface,
  d3HeapCpuStart,
  d3HeapGpuStart,
  d3HresultText,
  d3ListBarrier,
  d3ListClearRtv,
  d3ListClose,
  d3ListCopyBuffer,
  d3ListCopyTexture,
  d3ListDraw,
  d3ListDrawIndexed,
  d3ListReset,
  d3ListSetBlendFactor,
  d3ListSetHeaps,
  d3ListSetIndexBuffer,
  d3ListSetPipeline,
  d3ListSetRenderTargets,
  d3ListSetRootCbv,
  d3ListSetRootSignature,
  d3ListSetRootTable,
  d3ListSetScissors,
  d3ListSetTopology,
  d3ListSetVertexBuffers,
  d3ListSetViewports,
  d3Mark,
  d3NewEvent,
  d3QueueExecute,
  d3QueueSignal,
  d3ReadHandle,
  d3ReadString,
  d3Release,
  d3ResourceGpuAddress,
  d3ResourceMap,
  d3ResourceUnmap,
  d3SerializeRootSignature,
  DXGI_OUTPUT_DESC_MONITOR,
  DXGI_OUTPUT_DESC_SIZE,
  d3AdapterEnumOutputs,
  d3MonitorOfWindow,
  d3OutputDescription,
  d3OutputWaitForVBlank,
  d3SwapChainCurrentBackBuffer,
  d3SwapChainGetBuffer,
  d3SwapChainPresent,
  d3SwapChainResizeBuffers,
  d3Temp,
  d3TempGuid,
  d3Trace,
  d3TempString,
  d3WaitEvent,
} from "./d3d.ts";
import {
  d3AddressMode,
  d3BlendFactor,
  d3BlendOperation,
  d3BytesPerTexel,
  d3CompareFunction,
  d3TextureFormat,
  d3Topology,
  d3TopologyType,
  d3VertexFormat,
} from "./format.ts";
import {
  D3D12_ALL_SUBRESOURCES,
  D3D12_BLEND_ONE,
  D3D12_BLEND_OP_ADD,
  D3D12_BLEND_ZERO,
  D3D12_COMMAND_QUEUE_DESC_SIZE,
  D3D12_CBV_DESC_BYTES,
  D3D12_CBV_DESC_SIZE,
  D3D12_COMMAND_LIST_TYPE_DIRECT,
  D3D12_CULL_MODE_BACK,
  D3D12_CULL_MODE_FRONT,
  D3D12_CULL_MODE_NONE,
  D3D12_DESCRIPTOR_HEAP_CBV_SRV_UAV,
  D3D12_DESCRIPTOR_HEAP_DESC_SIZE,
  D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE,
  D3D12_DESCRIPTOR_HEAP_RTV,
  D3D12_DESCRIPTOR_HEAP_SAMPLER,
  D3D12_DESCRIPTOR_RANGE_BASE,
  D3D12_DESCRIPTOR_RANGE_COUNT,
  D3D12_DESCRIPTOR_RANGE_OFFSET,
  D3D12_DESCRIPTOR_RANGE_SIZE,
  D3D12_DESCRIPTOR_RANGE_SPACE,
  D3D12_DESCRIPTOR_RANGE_TYPE,
  D3D12_DESCRIPTOR_RANGE_TYPE_CBV,
  D3D12_DESCRIPTOR_RANGE_TYPE_SAMPLER,
  D3D12_DESCRIPTOR_RANGE_TYPE_SRV,
  D3D12_FILL_MODE_SOLID,
  D3D12_HEAP_PROPERTIES_SIZE,
  D3D12_HEAP_TYPE_DEFAULT,
  D3D12_HEAP_TYPE_READBACK,
  D3D12_HEAP_TYPE_UPLOAD,
  D3D12_INDEX_BUFFER_VIEW_BYTES,
  D3D12_INDEX_BUFFER_VIEW_FORMAT,
  D3D12_INDEX_BUFFER_VIEW_SIZE,
  D3D12_INPUT_CLASSIFICATION_PER_INSTANCE,
  D3D12_INPUT_CLASSIFICATION_PER_VERTEX,
  D3D12_INPUT_ELEMENT_CLASS,
  D3D12_INPUT_ELEMENT_DESC_SIZE,
  D3D12_INPUT_ELEMENT_FORMAT,
  D3D12_INPUT_ELEMENT_INDEX,
  D3D12_INPUT_ELEMENT_NAME,
  D3D12_INPUT_ELEMENT_OFFSET,
  D3D12_INPUT_ELEMENT_RATE,
  D3D12_INPUT_ELEMENT_SLOT,
  D3D12_LOGIC_OP_NOOP,
  D3D12_PSO_BLEND_ALPHA_TO_COVERAGE,
  D3D12_PSO_BLEND_TARGETS,
  D3D12_PSO_DEPTH_STENCIL,
  D3D12_PSO_DESC_SIZE,
  D3D12_PSO_DSV_FORMAT,
  D3D12_PSO_INPUT_LAYOUT,
  D3D12_PSO_PS,
  D3D12_PSO_RASTERIZER,
  D3D12_PSO_RENDER_TARGET_COUNT,
  D3D12_PSO_ROOT_SIGNATURE,
  D3D12_PSO_RTV_FORMATS,
  D3D12_PSO_SAMPLE_COUNT,
  D3D12_PSO_SAMPLE_MASK,
  D3D12_PSO_TOPOLOGY_TYPE,
  D3D12_PSO_VS,
  D3D12_RASTERIZER_CULL,
  D3D12_RASTERIZER_DEPTH_CLIP,
  D3D12_RASTERIZER_FILL,
  D3D12_RASTERIZER_FRONT_CCW,
  D3D12_RECT_SIZE,
  D3D12_RESOURCE_BARRIER_AFTER,
  D3D12_RESOURCE_BARRIER_BEFORE,
  D3D12_RESOURCE_BARRIER_RESOURCE,
  D3D12_RESOURCE_BARRIER_SIZE,
  D3D12_RESOURCE_BARRIER_SUBRESOURCE,
  D3D12_RESOURCE_DESC_ALIGNMENT,
  D3D12_RESOURCE_DESC_DEPTH,
  D3D12_RESOURCE_DESC_DIMENSION,
  D3D12_RESOURCE_DESC_FLAGS,
  D3D12_RESOURCE_DESC_FORMAT,
  D3D12_RESOURCE_DESC_HEIGHT,
  D3D12_RESOURCE_DESC_LAYOUT,
  D3D12_RESOURCE_DESC_MIPS,
  D3D12_RESOURCE_DESC_SAMPLE_COUNT,
  D3D12_RESOURCE_DESC_SIZE,
  D3D12_RESOURCE_DESC_WIDTH,
  D3D12_RESOURCE_DIMENSION_BUFFER,
  D3D12_RESOURCE_DIMENSION_TEXTURE1D,
  D3D12_RESOURCE_DIMENSION_TEXTURE2D,
  D3D12_RESOURCE_DIMENSION_TEXTURE3D,
  D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,
  D3D12_RESOURCE_STATE_COPY_DEST,
  D3D12_RESOURCE_STATE_COPY_SOURCE,
  D3D12_RESOURCE_STATE_GENERIC_READ,
  D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE,
  D3D12_RESOURCE_STATE_PRESENT,
  D3D12_RESOURCE_STATE_RENDER_TARGET,
  D3D12_ROOT_PARAMETER_RANGES,
  D3D12_ROOT_PARAMETER_RANGE_COUNT,
  D3D12_ROOT_PARAMETER_REGISTER,
  D3D12_ROOT_PARAMETER_SIZE,
  D3D12_ROOT_PARAMETER_SPACE,
  D3D12_ROOT_PARAMETER_TYPE,
  D3D12_ROOT_PARAMETER_TYPE_CBV,
  D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE,
  D3D12_ROOT_SIGNATURE_DESC_COUNT,
  D3D12_ROOT_SIGNATURE_DESC_FLAGS,
  D3D12_ROOT_SIGNATURE_DESC_PARAMETERS,
  D3D12_ROOT_SIGNATURE_DESC_SIZE,
  D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER,
  D3D12_RT_BLEND_DESC_SIZE,
  D3D12_RT_BLEND_DST,
  D3D12_RT_BLEND_DST_ALPHA,
  D3D12_RT_BLEND_ENABLE,
  D3D12_RT_BLEND_LOGIC_OP,
  D3D12_RT_BLEND_OP,
  D3D12_RT_BLEND_OP_ALPHA,
  D3D12_RT_BLEND_SRC,
  D3D12_RT_BLEND_SRC_ALPHA,
  D3D12_RT_BLEND_WRITE_MASK,
  D3D12_RTV_DESC_DIMENSION,
  D3D12_RTV_DESC_FORMAT,
  D3D12_RTV_DESC_MIP_SLICE,
  D3D12_RTV_DESC_SIZE,
  D3D12_RTV_DIMENSION_TEXTURE2D,
  D3D12_SAMPLER_DESC_ADDRESS_U,
  D3D12_SAMPLER_DESC_ADDRESS_V,
  D3D12_SAMPLER_DESC_ADDRESS_W,
  D3D12_SAMPLER_DESC_COMPARISON,
  D3D12_SAMPLER_DESC_FILTER,
  D3D12_SAMPLER_DESC_MAX_ANISOTROPY,
  D3D12_SAMPLER_DESC_MAX_LOD,
  D3D12_SAMPLER_DESC_MIN_LOD,
  D3D12_SAMPLER_DESC_SIZE,
  D3D12_SHADER_VISIBILITY_ALL,
  D3D12_SRV_DESC_ARRAY_FIRST,
  D3D12_SRV_DESC_ARRAY_SIZE,
  D3D12_SRV_DESC_DIMENSION,
  D3D12_SRV_DESC_FORMAT,
  D3D12_SRV_DESC_MAPPING,
  D3D12_SRV_DESC_MIP_LEVELS,
  D3D12_SRV_DESC_MOST_DETAILED_MIP,
  D3D12_SRV_DESC_SIZE,
  D3D12_SRV_DIMENSION_TEXTURE1D,
  D3D12_SRV_DIMENSION_TEXTURE2D,
  D3D12_SRV_DIMENSION_TEXTURE2DARRAY,
  D3D12_SRV_DIMENSION_TEXTURE3D,
  D3D12_SRV_DIMENSION_TEXTURECUBE,
  D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING,
  D3D12_TEXTURE_COPY_FOOTPRINT_DEPTH,
  D3D12_TEXTURE_COPY_FOOTPRINT_FORMAT,
  D3D12_TEXTURE_COPY_FOOTPRINT_HEIGHT,
  D3D12_TEXTURE_COPY_FOOTPRINT_ROW_PITCH,
  D3D12_TEXTURE_COPY_FOOTPRINT_WIDTH,
  D3D12_TEXTURE_COPY_LOCATION_FOOTPRINT,
  D3D12_TEXTURE_COPY_LOCATION_RESOURCE,
  D3D12_TEXTURE_COPY_LOCATION_SIZE,
  D3D12_TEXTURE_COPY_LOCATION_SUBRESOURCE,
  D3D12_TEXTURE_COPY_LOCATION_TYPE,
  D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT,
  D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX,
  D3D12_TEXTURE_LAYOUT_ROW_MAJOR,
  D3D12_VERTEX_BUFFER_VIEW_BYTES,
  D3D12_VERTEX_BUFFER_VIEW_SIZE,
  D3D12_VERTEX_BUFFER_VIEW_STRIDE,
  D3D12_VIEWPORT_SIZE,
  D3D_FEATURE_LEVEL_11_0,
  D3D_ROOT_SIGNATURE_VERSION_1,
  DXGI_ADAPTER_FLAG_SOFTWARE,
  DXGI_ALPHA_MODE_IGNORE,
  DXGI_ALPHA_MODE_PREMULTIPLIED,
  DXGI_SCALING_NONE,
  DXGI_SCALING_STRETCH,
  DXGI_SWAP_CHAIN_ALPHA,
  DXGI_SWAP_CHAIN_BUFFERS,
  DXGI_SWAP_CHAIN_DESC1_SIZE,
  DXGI_SWAP_CHAIN_EFFECT,
  DXGI_SWAP_CHAIN_FORMAT,
  DXGI_SWAP_CHAIN_HEIGHT,
  DXGI_SWAP_CHAIN_SAMPLE_COUNT,
  DXGI_SWAP_CHAIN_SCALING,
  DXGI_SWAP_CHAIN_USAGE,
  DXGI_SWAP_CHAIN_WIDTH,
  DXGI_SWAP_EFFECT_FLIP_DISCARD,
  DXGI_USAGE_RENDER_TARGET_OUTPUT,
  IID_ID3D12_COMMAND_ALLOCATOR,
  IID_ID3D12_COMMAND_QUEUE,
  IID_ID3D12_DEBUG,
  IID_ID3D12_DESCRIPTOR_HEAP,
  IID_ID3D12_DEVICE,
  IID_ID3D12_FENCE,
  IID_ID3D12_GRAPHICS_COMMAND_LIST,
  IID_ID3D12_PIPELINE_STATE,
  IID_ID3D12_RESOURCE,
  IID_ID3D12_ROOT_SIGNATURE,
  IID_IDCOMPOSITION_DEVICE,
  IID_IDXGI_FACTORY2,
  IID_IDXGI_SWAP_CHAIN3,
} from "./layout.ts";
import { analyzeWgsl, formatDiagnostic } from "../wgsl/index.ts";
import type { CheckedModule } from "../wgsl/index.ts";
import { readyBytes, readyStagesOf, writeReadyWords } from "../ready-shader.ts";
import type { ReadyStage } from "../ready-shader.ts";
import { D3D12PipelineLibrary, d3PipelineName } from "./pipeline-library.ts";
import { writeHlsl } from "../wgsl/hlsl.ts";
import type { EntryPointInfo, ResourceInfo } from "../wgsl/reflect.ts";
import type {
  GPUBindGroupDescriptor,
  GPUBindGroupLayoutDescriptor,
  GPUBindingResource,
  GPUBindGroup,
  GPUBindGroupLayout,
  GPUBuffer,
  GPUBufferBinding,
  GPUBufferDescriptor,
  GPUColor,
  GPUExtent3D,
  GPUImageCopyBuffer,
  GPUImageCopyTexture,
  GPUImageDataLayout,
  GPUIndexFormat,
  GPUObjectDescriptorBase,
  GPUPipelineLayout,
  GPUPipelineLayoutDescriptor,
  GPURenderPassDescriptor,
  GPURenderPipeline,
  GPURenderPipelineDescriptor,
  GPUSamplerDescriptor,
  GPUShaderModule,
  GPUShaderModuleDescriptor,
  GPUTexture,
  GPUTextureDescriptor,
  GPUCanvasAlphaMode,
  GPUTextureFormat,
  GPUTextureViewDescriptor,
} from "../api.ts";

const D3D12_MAX_BIND_GROUPS = 4;
const D3D12_MAX_VERTEX_BUFFERS = 8;
const D3D12_STAGE_VERTEX = 1;
const D3D12_STAGE_FRAGMENT = 2;
const D3D12_WAIT_MILLIS = 30000;
const D3D12_RTV_SLOTS = 256;
const D3D12_FRAME_SRV_SLOTS = 4096;
const D3D12_FRAME_SAMPLER_SLOTS = 512;
const D3D12_ROW_PITCH_ALIGNMENT = 256;
const D3D12_PLACEMENT_ALIGNMENT = 512;
// The texels of the texture writes: the first stage, the largest that is kept for the next ones, and how much waits for a submit at most.
const D3D12_STAGE_FIRST = 1 << 16, D3D12_STAGE_KEPT = 1 << 21, D3D12_STAGED_MOST = 1 << 25;
const D3D12_BUFFER_USAGE_MAP_READ = 0x1;
const D3D12_BUFFER_USAGE_COPY_SRC = 0x4;
const D3D12_BUFFER_USAGE_COPY_DST = 0x8;
const D3D12_BUFFER_USAGE_INDEX = 0x10;
const D3D12_BUFFER_USAGE_VERTEX = 0x20;
const D3D12_BUFFER_USAGE_UNIFORM = 0x40;
const D3D12_BUFFER_USAGE_STORAGE = 0x80;

function d3Error(message: string): Error {
  return new Error("WebGPU/D3D12: " + message);
}

function d3Check(ok: boolean, message: string): void {
  if (!ok) throw d3Error(message);
}

function d3Hr(result: number, what: string): void {
  if (result >= 0) return;
  let text = what + " failed (HRESULT " + d3HresultText(result) + ")";
  const shared = D3D12Device.shared;
  if (shared !== null && shared.handle !== 0) {
    const removed = d3DeviceRemovedReason(shared.handle);
    if (removed !== 0) text += "; the device was removed (" + d3HresultText(removed) + ")";
  }
  throw d3Error(text);
}

function d3RoundUp(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

// Narrowing helpers (ntsc Strong has no casts: `instanceof` narrows).
function d3BufferOf(x: GPUBuffer): D3D12Buffer {
  if (x instanceof D3D12Buffer) return x;
  throw d3Error("expected a buffer created by this device");
}
function d3TextureOf(x: GPUTexture): D3D12Texture {
  if (x instanceof D3D12Texture) return x;
  throw d3Error("expected a texture created by this device");
}
function d3TextureViewOf(x: GPUBindingResource): D3D12TextureView {
  if (x instanceof D3D12TextureView) return x;
  throw d3Error("expected a texture view created by this device");
}
function d3SamplerOf(x: GPUBindingResource): D3D12Sampler {
  if (x instanceof D3D12Sampler) return x;
  throw d3Error("expected a sampler created by this device");
}
function d3ShaderModuleOf(x: GPUShaderModule): D3D12ShaderModule {
  if (x instanceof D3D12ShaderModule) return x;
  throw d3Error("expected a shader module created by this device");
}
function d3BindGroupLayoutOf(x: GPUBindGroupLayout): D3D12BindGroupLayout {
  if (x instanceof D3D12BindGroupLayout) return x;
  throw d3Error("expected a bind group layout created by this device");
}
function d3PipelineLayoutOf(x: GPUPipelineLayout): D3D12PipelineLayout {
  if (x instanceof D3D12PipelineLayout) return x;
  throw d3Error("expected a pipeline layout created by this device");
}
function d3BindGroupOf(x: GPUBindGroup): D3D12BindGroup {
  if (x instanceof D3D12BindGroup) return x;
  throw d3Error("expected a bind group created by this device");
}
function d3PipelineOf(x: GPURenderPipeline): D3D12RenderPipeline {
  if (x instanceof D3D12RenderPipeline) return x;
  throw d3Error("expected a render pipeline created by this device");
}

function d3IsBufferBinding(resource: GPUBindingResource): resource is GPUBufferBinding {
  return !(resource instanceof D3D12Sampler) && !(resource instanceof D3D12TextureView);
}

function d3ExtentWidth(e: GPUExtent3D): number {
  return e.width;
}
function d3ExtentHeight(e: GPUExtent3D): number {
  return e.height === undefined ? 1 : e.height;
}
function d3ExtentDepth(e: GPUExtent3D): number {
  return e.depthOrArrayLayers === undefined ? 1 : e.depthOrArrayLayers;
}

// ---- barriers and resource creation ------------------------------------------------------------------------------

// One transition barrier on `list` (state tracking lives in the callers).
function d3Transition(list: number, resource: number, subresource: number, before: number, after: number): void {
  const mark = d3Mark();
  const b = d3Temp(D3D12_RESOURCE_BARRIER_SIZE);
  mem.writeUsize(b, D3D12_RESOURCE_BARRIER_RESOURCE, resource);
  mem.writeU32(b, D3D12_RESOURCE_BARRIER_SUBRESOURCE, subresource);
  mem.writeU32(b, D3D12_RESOURCE_BARRIER_BEFORE, before);
  mem.writeU32(b, D3D12_RESOURCE_BARRIER_AFTER, after);
  d3ListBarrier(list, 1, b);
  d3Release(mark);
}

// A committed resource in a `heapType` heap; `desc` is a filled D3D12_RESOURCE_DESC. Returns the ID3D12Resource*.
function d3CreateCommitted(device: D3D12Device, heapType: number, desc: number, initialState: number, what: string): number {
  const mark = d3Mark();
  const props = d3Temp(D3D12_HEAP_PROPERTIES_SIZE);
  mem.writeU32(props, 0, heapType);
  mem.writeU32(props, 12, 1);
  mem.writeU32(props, 16, 1);
  const out = d3Temp(8);
  d3Hr(d3DeviceCreateCommittedResource(device.handle, props, 0, desc, initialState, 0, d3TempGuid(IID_ID3D12_RESOURCE), out), what);
  const resource = d3ReadHandle(out);
  d3Release(mark);
  return resource;
}

function d3BufferDesc(width: number): number {
  const desc = d3Temp(D3D12_RESOURCE_DESC_SIZE);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_DIMENSION, D3D12_RESOURCE_DIMENSION_BUFFER);
  mem.writeUsize(desc, D3D12_RESOURCE_DESC_ALIGNMENT, 0);
  mem.writeUsize(desc, D3D12_RESOURCE_DESC_WIDTH, width);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_HEIGHT, 1);
  mem.writeU16(desc, D3D12_RESOURCE_DESC_DEPTH, 1);
  mem.writeU16(desc, D3D12_RESOURCE_DESC_MIPS, 1);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_FORMAT, 0);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_SAMPLE_COUNT, 1);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_LAYOUT, D3D12_TEXTURE_LAYOUT_ROW_MAJOR);
  mem.writeU32(desc, D3D12_RESOURCE_DESC_FLAGS, 0);
  return desc;
}

// ---- buffer ---------------------------------------------------------------------------------------------------------

// An ID3D12Resource buffer in a CPU-visible heap, mapped for its whole life. UPLOAD heaps are CPU-written and GPU-read
// (state GENERIC_READ forever); READBACK heaps are GPU-written and CPU-read (state COPY_DEST forever).
export class D3D12RawBuffer {
  resource: number;
  contents: number;
  size: number;
  readback: boolean;

  constructor(device: D3D12Device, size: number, readback: boolean) {
    this.size = size;
    this.readback = readback;
    const mark = d3Mark();
    const desc = d3BufferDesc(size);
    this.resource = d3CreateCommitted(
      device,
      readback ? D3D12_HEAP_TYPE_READBACK : D3D12_HEAP_TYPE_UPLOAD,
      desc,
      readback ? D3D12_RESOURCE_STATE_COPY_DEST : D3D12_RESOURCE_STATE_GENERIC_READ,
      "CreateCommittedResource (" + size + "-byte buffer)",
    );
    const out = d3Temp(8);
    d3Hr(d3ResourceMap(this.resource, 0, 0, out), "ID3D12Resource::Map");
    this.contents = d3ReadHandle(out);
    if (!readback) mem.fill(this.contents, 0, size);
    d3Release(mark);
  }

  gpuAddress(): number {
    return d3ResourceGpuAddress(this.resource);
  }

  // READBACK heaps are cached CPU memory on some drivers: a fresh Map over the whole buffer makes the CPU see what the
  // GPU wrote since the previous mapping.
  refreshForRead(): void {
    d3ResourceUnmap(this.resource, 0, 0);
    const mark = d3Mark();
    const out = d3Temp(8);
    d3Hr(d3ResourceMap(this.resource, 0, 0, out), "ID3D12Resource::Map");
    this.contents = d3ReadHandle(out);
    d3Release(mark);
  }

  destroy(): void {
    d3ResourceUnmap(this.resource, 0, 0);
    d3ComRelease(this.resource);
    this.resource = 0;
  }
}

export class D3D12Buffer {
  label: string;
  size: number;
  usage: number;
  raw: D3D12RawBuffer;
  device: D3D12Device;
  destroyed: boolean;
  // 0 unmapped, 1 mapped for reading, 2 mapped for writing
  mapState: number;
  mappedOffset: number;
  mappedCopy: ArrayBuffer | null;

  constructor(device: D3D12Device, descriptor: GPUBufferDescriptor) {
    d3Check(descriptor.size > 0, "buffer size must be greater than 0");
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.size = descriptor.size;
    this.usage = descriptor.usage;
    this.device = device;
    this.destroyed = false;
    this.mapState = 0;
    this.mappedOffset = 0;
    this.mappedCopy = null;
    d3Check((descriptor.usage & D3D12_BUFFER_USAGE_STORAGE) === 0, "storage buffers are not supported by the Direct3D 12 backend (the WGSL to HLSL writer has no storage)");
    // Constant buffer views need 256-byte alignment; the allocation is rounded up to it.
    this.raw = new D3D12RawBuffer(device, d3RoundUp(descriptor.size, 256), (descriptor.usage & D3D12_BUFFER_USAGE_MAP_READ) !== 0);
    if (descriptor.mappedAtCreation === true) {
      this.mapState = 2;
      this.mappedCopy = new ArrayBuffer(descriptor.size);
    }
  }

  gpuAddress(): number {
    return this.raw.gpuAddress();
  }

  mapAsync(mode: number, offset?: number, size?: number): Promise<void> {
    d3Check(!this.destroyed, "buffer is destroyed");
    d3Check(this.mapState === 0, "buffer is already mapped");
    d3Check(mode === 1 || mode === 2, "mapAsync mode must be MAP_READ or MAP_WRITE");
    if (mode === 1) d3Check((this.usage & 1) !== 0, "buffer was not created with MAP_READ");
    else d3Check((this.usage & 2) !== 0, "buffer was not created with MAP_WRITE");
    // The GPU may still be writing what is about to be read.
    this.device.queue.completePending();
    if (this.raw.readback) this.raw.refreshForRead();
    this.mapState = mode === 1 ? 1 : 2;
    this.mappedOffset = offset === undefined ? 0 : offset;
    const length = size === undefined ? this.size - this.mappedOffset : size;
    const copy = new ArrayBuffer(length);
    this.mappedCopy = copy;
    if (mode === 1) {
      const bytes = new Uint8Array(copy);
      mem.copy(mem.bytes(bytes), this.raw.contents + this.mappedOffset, length);
    }
    return Promise.resolve();
  }

  getMappedRange(offset?: number, size?: number): ArrayBuffer {
    const copy = this.mappedCopy;
    if (this.mapState === 0 || copy === null) throw d3Error("buffer is not mapped");
    return copy;
  }

  unmap(): void {
    d3Check(this.mapState !== 0, "buffer is not mapped");
    const copy = this.mappedCopy;
    if (this.mapState === 2 && copy !== null) {
      const bytes = new Uint8Array(copy);
      mem.copy(this.raw.contents + this.mappedOffset, mem.bytes(bytes), bytes.length);
    }
    this.mapState = 0;
    this.mappedCopy = null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // A submission in flight may still use it.
    this.device.queue.completePending();
    this.raw.destroy();
  }
}

// ---- texture ---------------------------------------------------------------------------------------------------------

export class D3D12Texture {
  label: string;
  width: number;
  height: number;
  depthOrArrayLayers: number;
  mipLevelCount: number;
  sampleCount: number;
  dimension: "1d" | "2d" | "3d";
  format: GPUTextureFormat;
  usage: number;
  device: D3D12Device;
  resource: number;
  dxgiFormat: number;
  destroyed: boolean;
  ownsResource: boolean;
  // The state the resource is in at this point of command recording (the last transition recorded).
  state: number;
  // Surface textures: the swapchain they belong to (null otherwise); they end every list in the PRESENT state.
  surface: D3D12Surface | null;

  constructor(device: D3D12Device, descriptor: GPUTextureDescriptor, existing: number) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.device = device;
    this.width = d3ExtentWidth(descriptor.size);
    this.height = d3ExtentHeight(descriptor.size);
    this.depthOrArrayLayers = d3ExtentDepth(descriptor.size);
    this.mipLevelCount = descriptor.mipLevelCount === undefined ? 1 : descriptor.mipLevelCount;
    this.sampleCount = descriptor.sampleCount === undefined ? 1 : descriptor.sampleCount;
    this.dimension = descriptor.dimension === undefined ? "2d" : descriptor.dimension;
    this.format = descriptor.format;
    this.usage = descriptor.usage;
    this.destroyed = false;
    this.ownsResource = true;
    this.surface = null;
    this.state = 0;
    this.resource = 0;
    this.dxgiFormat = d3TextureFormat(descriptor.format);
    d3Check(this.dxgiFormat !== 0, "unsupported texture format '" + descriptor.format + "' (depth, stencil and packed formats are not supported yet)");
    if (existing !== 0) {
      this.resource = existing;
      this.ownsResource = false;
      this.state = D3D12_RESOURCE_STATE_PRESENT;
      return;
    }
    d3Check(this.width > 0 && this.height > 0 && this.depthOrArrayLayers > 0, "texture dimensions must be greater than 0");
    d3Check(this.sampleCount === 1, "multisampled textures are not supported by the Direct3D 12 backend yet");
    const mark = d3Mark();
    const desc = d3Temp(D3D12_RESOURCE_DESC_SIZE);
    mem.writeU32(
      desc,
      D3D12_RESOURCE_DESC_DIMENSION,
      this.dimension === "1d" ? D3D12_RESOURCE_DIMENSION_TEXTURE1D : this.dimension === "3d" ? D3D12_RESOURCE_DIMENSION_TEXTURE3D : D3D12_RESOURCE_DIMENSION_TEXTURE2D,
    );
    mem.writeU32(desc, D3D12_RESOURCE_DESC_WIDTH, this.width);
    mem.writeU32(desc, D3D12_RESOURCE_DESC_HEIGHT, this.height);
    mem.writeU16(desc, D3D12_RESOURCE_DESC_DEPTH, this.depthOrArrayLayers);
    mem.writeU16(desc, D3D12_RESOURCE_DESC_MIPS, this.mipLevelCount);
    mem.writeU32(desc, D3D12_RESOURCE_DESC_FORMAT, this.dxgiFormat);
    mem.writeU32(desc, D3D12_RESOURCE_DESC_SAMPLE_COUNT, 1);
    mem.writeU32(desc, D3D12_RESOURCE_DESC_FLAGS, (descriptor.usage & 16) !== 0 ? D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET : 0);
    // Committed resources are zero-initialized by the runtime, as WebGPU promises.
    this.resource = d3CreateCommitted(device, D3D12_HEAP_TYPE_DEFAULT, desc, 0, "CreateCommittedResource (texture " + this.width + "x" + this.height + ")");
    d3Release(mark);
  }

  layerCount(): number {
    return this.dimension === "3d" ? 1 : this.depthOrArrayLayers;
  }

  // Index of a subresource: mip + layer * mipLevelCount.
  subresource(mip: number, layer: number): number {
    return mip + layer * this.mipLevelCount;
  }

  // Moves the whole resource to `target` on `list` (a no-op when it is already there).
  useState(list: number, target: number): void {
    if (this.state === target) return;
    d3Transition(list, this.resource, D3D12_ALL_SUBRESOURCES, this.state, target);
    this.state = target;
  }

  createView(descriptor?: GPUTextureViewDescriptor): D3D12TextureView {
    d3Check(!this.destroyed, "texture is destroyed");
    return new D3D12TextureView(this, descriptor);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.device.queue.settle();
    if (this.ownsResource) d3ComRelease(this.resource);
  }
}

export class D3D12TextureView {
  label: string;
  texture: D3D12Texture;
  format: GPUTextureFormat;
  dimension: string;
  baseMip: number;
  mips: number;
  baseLayer: number;
  layers: number;
  width: number;
  height: number;

  constructor(texture: D3D12Texture, descriptor?: GPUTextureViewDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.texture = texture;
    this.format = descriptor !== undefined && descriptor.format !== undefined ? descriptor.format : texture.format;
    d3Check(this.format === texture.format, "a texture view cannot reinterpret the format of its texture on the Direct3D 12 backend yet");
    this.baseMip = descriptor !== undefined && descriptor.baseMipLevel !== undefined ? descriptor.baseMipLevel : 0;
    this.mips = descriptor !== undefined && descriptor.mipLevelCount !== undefined ? descriptor.mipLevelCount : texture.mipLevelCount - this.baseMip;
    this.baseLayer = descriptor !== undefined && descriptor.baseArrayLayer !== undefined ? descriptor.baseArrayLayer : 0;
    this.layers = descriptor !== undefined && descriptor.arrayLayerCount !== undefined ? descriptor.arrayLayerCount : texture.layerCount() - this.baseLayer;
    this.dimension =
      descriptor !== undefined && descriptor.dimension !== undefined
        ? descriptor.dimension
        : texture.dimension === "3d"
          ? "3d"
          : texture.dimension === "1d"
            ? "1d"
            : texture.depthOrArrayLayers > 1
              ? "2d-array"
              : "2d";
    let levelWidth = texture.width;
    let levelHeight = texture.height;
    for (let i = 0; i < this.baseMip; i++) {
      levelWidth = Math.max(1, Math.floor(levelWidth / 2));
      levelHeight = Math.max(1, Math.floor(levelHeight / 2));
    }
    this.width = levelWidth;
    this.height = levelHeight;
  }

  // Writes this view's shader resource view into the descriptor at CPU handle `handle`.
  writeSrv(device: D3D12Device, handle: number): void {
    const mark = d3Mark();
    const desc = d3Temp(D3D12_SRV_DESC_SIZE);
    mem.writeU32(desc, D3D12_SRV_DESC_FORMAT, this.texture.dxgiFormat);
    mem.writeU32(desc, D3D12_SRV_DESC_MAPPING, D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING);
    mem.writeU32(desc, D3D12_SRV_DESC_MOST_DETAILED_MIP, this.baseMip);
    mem.writeU32(desc, D3D12_SRV_DESC_MIP_LEVELS, this.mips);
    if (this.dimension === "2d") {
      d3Check(this.baseLayer === 0, "a 2d view of a layer other than 0 needs a 2d-array view");
      mem.writeU32(desc, D3D12_SRV_DESC_DIMENSION, D3D12_SRV_DIMENSION_TEXTURE2D);
    } else if (this.dimension === "2d-array") {
      mem.writeU32(desc, D3D12_SRV_DESC_DIMENSION, D3D12_SRV_DIMENSION_TEXTURE2DARRAY);
      mem.writeU32(desc, D3D12_SRV_DESC_ARRAY_FIRST, this.baseLayer);
      mem.writeU32(desc, D3D12_SRV_DESC_ARRAY_SIZE, this.layers);
    } else if (this.dimension === "3d") {
      mem.writeU32(desc, D3D12_SRV_DESC_DIMENSION, D3D12_SRV_DIMENSION_TEXTURE3D);
    } else if (this.dimension === "1d") {
      mem.writeU32(desc, D3D12_SRV_DESC_DIMENSION, D3D12_SRV_DIMENSION_TEXTURE1D);
    } else if (this.dimension === "cube") {
      mem.writeU32(desc, D3D12_SRV_DESC_DIMENSION, D3D12_SRV_DIMENSION_TEXTURECUBE);
    } else {
      throw d3Error("unsupported texture view dimension '" + this.dimension + "'");
    }
    d3DeviceCreateSrv(device.handle, this.texture.resource, desc, handle);
    d3Release(mark);
  }
}

// ---- sampler ----------------------------------------------------------------------------------------------------------

export class D3D12Sampler {
  label: string;
  filter: number;
  addressU: number;
  addressV: number;
  addressW: number;
  comparison: number;
  minLod: number;
  maxLod: number;
  anisotropy: number;

  constructor(descriptor?: GPUSamplerDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    const mag = descriptor !== undefined && descriptor.magFilter !== undefined ? descriptor.magFilter : "nearest";
    const min = descriptor !== undefined && descriptor.minFilter !== undefined ? descriptor.minFilter : "nearest";
    const mip = descriptor !== undefined && descriptor.mipmapFilter !== undefined ? descriptor.mipmapFilter : "nearest";
    const compare = descriptor !== undefined && descriptor.compare !== undefined;
    // D3D12_FILTER: bit 0 mip linear, bit 2 mag linear, bit 4 min linear, bit 7 comparison.
    this.filter = (min === "linear" ? 0x10 : 0) | (mag === "linear" ? 0x4 : 0) | (mip === "linear" ? 0x1 : 0) | (compare ? 0x80 : 0);
    this.addressU = d3AddressMode(descriptor !== undefined && descriptor.addressModeU !== undefined ? descriptor.addressModeU : "clamp-to-edge");
    this.addressV = d3AddressMode(descriptor !== undefined && descriptor.addressModeV !== undefined ? descriptor.addressModeV : "clamp-to-edge");
    this.addressW = d3AddressMode(descriptor !== undefined && descriptor.addressModeW !== undefined ? descriptor.addressModeW : "clamp-to-edge");
    this.comparison = descriptor !== undefined && descriptor.compare !== undefined ? d3CompareFunction(descriptor.compare) : 1;
    this.minLod = descriptor !== undefined && descriptor.lodMinClamp !== undefined ? descriptor.lodMinClamp : 0;
    this.maxLod = descriptor !== undefined && descriptor.lodMaxClamp !== undefined ? descriptor.lodMaxClamp : 32;
    this.anisotropy = descriptor !== undefined && descriptor.maxAnisotropy !== undefined ? descriptor.maxAnisotropy : 1;
  }

  writeDescriptor(device: D3D12Device, handle: number): void {
    const mark = d3Mark();
    const desc = d3Temp(D3D12_SAMPLER_DESC_SIZE);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_FILTER, this.filter);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_ADDRESS_U, this.addressU);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_ADDRESS_V, this.addressV);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_ADDRESS_W, this.addressW);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_MAX_ANISOTROPY, this.anisotropy);
    mem.writeU32(desc, D3D12_SAMPLER_DESC_COMPARISON, this.comparison);
    mem.writeF32(desc, D3D12_SAMPLER_DESC_MIN_LOD, this.minLod);
    mem.writeF32(desc, D3D12_SAMPLER_DESC_MAX_LOD, this.maxLod);
    d3DeviceCreateSampler(device.handle, desc, handle);
    d3Release(mark);
  }
}

// ---- shader module ----------------------------------------------------------------------------------------------------

export class D3D12ShaderModule {
  label: string;
  source: string;
  // The entries that were compiled before. The source is read when one that was not is asked for.
  ready: ReadyStage[];
  read: CheckedModule | null = null;

  constructor(descriptor: GPUShaderModuleDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.source = descriptor.code;
    this.ready = readyStagesOf(descriptor.code);
    if (this.ready.length === 0) this.analyzed();
  }
  analyzed(): CheckedModule {
    if (this.read !== null) return this.read;
    const analysis = analyzeWgsl(this.source);
    const checked = analysis.checked;
    if (!analysis.ok || checked === null) {
      let text = "";
      for (let i = 0; i < analysis.diagnostics.length; i++) {
        const diagnostic = analysis.diagnostics[i];
        if (diagnostic !== undefined) text += "\n  " + formatDiagnostic(diagnostic);
      }
      throw d3Error("shader module '" + this.label + "' has errors:" + text);
    }
    this.read = checked;
    return checked;
  }
  readyEntry(name: string, stage: string): ReadyStage | undefined {
    for (const entry of this.ready) if (entry.info.name === name && (stage === "" || entry.info.stage === stage)) return entry;
    return undefined;
  }
}

// ---- bind group layout -------------------------------------------------------------------------------------------------

// kind: 0 buffer, 1 texture, 2 sampler
export interface D3LayoutEntry {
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

function d3SortedByBinding(entries: D3LayoutEntry[]): D3LayoutEntry[] {
  const sorted = entries.slice();
  sorted.sort((a, b) => a.binding - b.binding);
  return sorted;
}

export class D3D12BindGroupLayout {
  label: string;
  entries: D3LayoutEntry[];
  device: D3D12Device;

  constructor(device: D3D12Device, descriptor: GPUBindGroupLayoutDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.device = device;
    this.entries = [];
    for (let i = 0; i < descriptor.entries.length; i++) {
      const e = descriptor.entries[i];
      if (e === undefined) continue;
      for (let k = 0; k < this.entries.length; k++) {
        const other = this.entries[k];
        d3Check(other === undefined || other.binding !== e.binding, "bind group layout has two entries for binding " + e.binding);
      }
      let kind = -1;
      if (e.buffer !== undefined) kind = 0;
      else if (e.texture !== undefined) kind = 1;
      else if (e.sampler !== undefined) kind = 2;
      d3Check(kind >= 0, "bind group layout entry " + e.binding + " needs a buffer, texture or sampler");
      const bufferType = e.buffer !== undefined && e.buffer.type !== undefined ? e.buffer.type : "uniform";
      d3Check(kind !== 0 || bufferType === "uniform", "binding " + e.binding + ": only uniform buffers are supported by the Direct3D 12 backend");
      const entry: D3LayoutEntry = {
        binding: e.binding,
        visibility: e.visibility,
        kind,
        bufferType,
        hasDynamicOffset: e.buffer !== undefined && e.buffer.hasDynamicOffset === true,
        sampleType: e.texture !== undefined && e.texture.sampleType !== undefined ? e.texture.sampleType : "float",
        viewDimension: e.texture !== undefined && e.texture.viewDimension !== undefined ? e.texture.viewDimension : "2d",
        multisampled: e.texture !== undefined && e.texture.multisampled === true,
        samplerType: e.sampler !== undefined && e.sampler.type !== undefined ? e.sampler.type : "filtering",
      };
      this.entries.push(entry);
    }
  }

  // Entries that live in the CBV/SRV descriptor table: textures and uniform buffers without a dynamic offset.
  tableEntries(): D3LayoutEntry[] {
    const out: D3LayoutEntry[] = [];
    const sorted = d3SortedByBinding(this.entries);
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      if (e !== undefined && (e.kind === 1 || (e.kind === 0 && !e.hasDynamicOffset))) out.push(e);
    }
    return out;
  }

  samplerEntries(): D3LayoutEntry[] {
    const out: D3LayoutEntry[] = [];
    const sorted = d3SortedByBinding(this.entries);
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      if (e !== undefined && e.kind === 2) out.push(e);
    }
    return out;
  }

  // Uniform buffers with a dynamic offset (root CBVs), in binding order: the order dynamic offsets are consumed in.
  dynamicEntries(): D3LayoutEntry[] {
    const out: D3LayoutEntry[] = [];
    const sorted = d3SortedByBinding(this.entries);
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      if (e !== undefined && e.kind === 0 && e.hasDynamicOffset) out.push(e);
    }
    return out;
  }
}

// ---- pipeline layout (root signature) ---------------------------------------------------------------------------------

// Where a bind group's pieces land in the root signature: the parameter index of its CBV/SRV table, its sampler table,
// and one root CBV per dynamic-offset uniform (-1 when absent).
export interface D3GroupSlots {
  resourceTable: number;
  samplerTable: number;
  dynamicCbvs: number[];
}

export class D3D12PipelineLayout {
  label: string;
  bindGroupLayouts: D3D12BindGroupLayout[];
  device: D3D12Device;
  handle: number;
  slots: D3GroupSlots[];

  constructor(device: D3D12Device, layouts: D3D12BindGroupLayout[], label: string) {
    d3Check(layouts.length <= D3D12_MAX_BIND_GROUPS, "at most " + D3D12_MAX_BIND_GROUPS + " bind groups are supported");
    this.label = label;
    this.device = device;
    this.bindGroupLayouts = layouts;
    this.handle = 0;
    this.slots = [];
  }

  // The root signature is created on first use: automatic layouts grow their entries after construction.
  ensure(): number {
    if (this.handle !== 0) return this.handle;
    const mark = d3Mark();
    // First pass: how many parameters and ranges there are.
    let parameterCount = 0;
    let rangeCount = 0;
    for (let g = 0; g < this.bindGroupLayouts.length; g++) {
      const layout = this.bindGroupLayouts[g];
      if (layout === undefined) continue;
      const tableCount = layout.tableEntries().length;
      const samplerCount = layout.samplerEntries().length;
      if (tableCount > 0) {
        parameterCount++;
        rangeCount += tableCount;
      }
      if (samplerCount > 0) {
        parameterCount++;
        rangeCount += samplerCount;
      }
      parameterCount += layout.dynamicEntries().length;
    }
    const parameters = d3Temp(parameterCount * D3D12_ROOT_PARAMETER_SIZE + 32);
    const ranges = d3Temp(rangeCount * D3D12_DESCRIPTOR_RANGE_SIZE + 32);
    let p = 0;
    let r = 0;
    this.slots = [];
    for (let g = 0; g < this.bindGroupLayouts.length; g++) {
      const layout = this.bindGroupLayouts[g];
      const slot: D3GroupSlots = { resourceTable: -1, samplerTable: -1, dynamicCbvs: [] };
      if (layout !== undefined) {
        const table = layout.tableEntries();
        if (table.length > 0) {
          const o = p * D3D12_ROOT_PARAMETER_SIZE;
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_TYPE, D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE);
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_RANGE_COUNT, table.length);
          mem.writeUsize(parameters, o + D3D12_ROOT_PARAMETER_RANGES, ranges + r * D3D12_DESCRIPTOR_RANGE_SIZE);
          for (let i = 0; i < table.length; i++) {
            const e = table[i];
            if (e === undefined) continue;
            const ro = (r + i) * D3D12_DESCRIPTOR_RANGE_SIZE;
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_TYPE, e.kind === 1 ? D3D12_DESCRIPTOR_RANGE_TYPE_SRV : D3D12_DESCRIPTOR_RANGE_TYPE_CBV);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_COUNT, 1);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_BASE, e.binding);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_SPACE, g);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_OFFSET, i);
          }
          r += table.length;
          slot.resourceTable = p;
          p++;
        }
        const samplers = layout.samplerEntries();
        if (samplers.length > 0) {
          const o = p * D3D12_ROOT_PARAMETER_SIZE;
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_TYPE, D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE);
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_RANGE_COUNT, samplers.length);
          mem.writeUsize(parameters, o + D3D12_ROOT_PARAMETER_RANGES, ranges + r * D3D12_DESCRIPTOR_RANGE_SIZE);
          for (let i = 0; i < samplers.length; i++) {
            const e = samplers[i];
            if (e === undefined) continue;
            const ro = (r + i) * D3D12_DESCRIPTOR_RANGE_SIZE;
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_TYPE, D3D12_DESCRIPTOR_RANGE_TYPE_SAMPLER);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_COUNT, 1);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_BASE, e.binding);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_SPACE, g);
            mem.writeU32(ranges, ro + D3D12_DESCRIPTOR_RANGE_OFFSET, i);
          }
          r += samplers.length;
          slot.samplerTable = p;
          p++;
        }
        const dynamic = layout.dynamicEntries();
        for (let i = 0; i < dynamic.length; i++) {
          const e = dynamic[i];
          if (e === undefined) continue;
          const o = p * D3D12_ROOT_PARAMETER_SIZE;
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_TYPE, D3D12_ROOT_PARAMETER_TYPE_CBV);
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_REGISTER, e.binding);
          mem.writeU32(parameters, o + D3D12_ROOT_PARAMETER_SPACE, g);
          slot.dynamicCbvs.push(p);
          p++;
        }
      }
      this.slots.push(slot);
    }
    d3Check(parameterCount <= 16, "the root signature would need " + parameterCount + " parameters (at most 16 are supported)");
    const desc = d3Temp(D3D12_ROOT_SIGNATURE_DESC_SIZE);
    mem.writeU32(desc, D3D12_ROOT_SIGNATURE_DESC_COUNT, parameterCount);
    mem.writeUsize(desc, D3D12_ROOT_SIGNATURE_DESC_PARAMETERS, parameters);
    mem.writeU32(desc, D3D12_ROOT_SIGNATURE_DESC_FLAGS, D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER);
    const blobs = d3Temp(16);
    const status = d3SerializeRootSignature(desc, D3D_ROOT_SIGNATURE_VERSION_1, blobs, blobs + 8);
    if (status < 0) {
      const errors = d3ReadHandle(blobs + 8);
      let text = "";
      if (errors !== 0) {
        text = ": " + d3ReadString(d3BlobPointer(errors), 0, Math.min(d3BlobSize(errors), 1000));
        d3ComRelease(errors);
      }
      throw d3Error("D3D12SerializeRootSignature failed (HRESULT " + d3HresultText(status) + ")" + text);
    }
    const blob = d3ReadHandle(blobs);
    const out = d3Temp(8);
    const created = d3DeviceCreateRootSignature(this.device.handle, 0, d3BlobPointer(blob), d3BlobSize(blob), d3TempGuid(IID_ID3D12_ROOT_SIGNATURE), out);
    d3ComRelease(blob);
    d3Hr(created, "ID3D12Device::CreateRootSignature");
    this.handle = d3ReadHandle(out);
    this.device.owned.push(this.handle);
    d3Release(mark);
    return this.handle;
  }

  findEntry(group: number, binding: number): D3LayoutEntry | null {
    if (group >= this.bindGroupLayouts.length) return null;
    const layout = this.bindGroupLayouts[group];
    if (layout === undefined) return null;
    for (let i = 0; i < layout.entries.length; i++) {
      const e = layout.entries[i];
      if (e !== undefined && e.binding === binding) return e;
    }
    return null;
  }
}

// ---- bind group ---------------------------------------------------------------------------------------------------------

export interface D3BoundEntry {
  binding: number;
  kind: number;
  buffer: D3D12Buffer | null;
  offset: number;
  size: number;
  textureView: D3D12TextureView | null;
  sampler: D3D12Sampler | null;
}

export class D3D12BindGroup {
  label: string;
  layout: D3D12BindGroupLayout;
  entries: D3BoundEntry[];
  // The descriptors written for the frame (command encoder) `tableFrame` at its generation `tableGeneration`.
  tableFrame: D3D12Frame | null;
  tableGeneration: number;
  resourceGpu: number;
  samplerGpu: number;

  constructor(descriptor: GPUBindGroupDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.layout = d3BindGroupLayoutOf(descriptor.layout);
    this.entries = [];
    this.tableFrame = null;
    this.tableGeneration = -1;
    this.resourceGpu = 0;
    this.samplerGpu = 0;
    const layoutEntries = this.layout.entries;
    d3Check(descriptor.entries.length === layoutEntries.length, "bind group has " + descriptor.entries.length + " entries but its layout has " + layoutEntries.length);
    for (let i = 0; i < layoutEntries.length; i++) {
      const le = layoutEntries[i];
      if (le === undefined) continue;
      let found: GPUBindingResource | null = null;
      for (let k = 0; k < descriptor.entries.length; k++) {
        const given = descriptor.entries[k];
        if (given !== undefined && given.binding === le.binding) found = given.resource;
      }
      d3Check(found !== null, "bind group is missing binding " + le.binding);
      const bound: D3BoundEntry = { binding: le.binding, kind: le.kind, buffer: null, offset: 0, size: 0, textureView: null, sampler: null };
      if (found !== null) {
        if (le.kind === 0) {
          d3Check(d3IsBufferBinding(found), "binding " + le.binding + " expects a buffer binding (use bufferBinding())");
          if (d3IsBufferBinding(found)) {
            const buffer = d3BufferOf(found.buffer);
            d3Check((buffer.usage & D3D12_BUFFER_USAGE_UNIFORM) !== 0, "binding " + le.binding + ": buffer lacks UNIFORM usage");
            const offset = found.offset === undefined ? 0 : found.offset;
            const size = found.size === undefined ? buffer.size - offset : found.size;
            d3Check(offset + size <= buffer.size, "binding " + le.binding + ": range exceeds the buffer");
            d3Check(offset % 256 === 0, "binding " + le.binding + ": uniform buffer offsets must be a multiple of 256");
            bound.buffer = buffer;
            bound.offset = offset;
            bound.size = size;
          }
        } else if (le.kind === 1) {
          const view = d3TextureViewOf(found);
          d3Check((view.texture.usage & 4) !== 0, "binding " + le.binding + ": texture lacks TEXTURE_BINDING usage");
          bound.textureView = view;
        } else {
          bound.sampler = d3SamplerOf(found);
        }
      }
      this.entries.push(bound);
    }
  }

  entryFor(binding: number): D3BoundEntry | null {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e !== undefined && e.binding === binding) return e;
    }
    return null;
  }

  // Writes the descriptors of this group into the shader-visible heaps of `frame` (once per frame) and remembers where.
  prepare(device: D3D12Device, frame: D3D12Frame): void {
    if (this.tableFrame === frame && this.tableGeneration === frame.generation) return;
    const table = this.layout.tableEntries();
    if (table.length > 0) {
      const start = frame.reserveResources(table.length);
      this.resourceGpu = frame.resourceGpuStart + start * device.resourceIncrement;
      for (let i = 0; i < table.length; i++) {
        const layoutEntry = table[i];
        if (layoutEntry === undefined) continue;
        const e = this.entryFor(layoutEntry.binding);
        if (e === null) continue;
        const handle = frame.resourceCpuStart + (start + i) * device.resourceIncrement;
        if (e.kind === 1 && e.textureView !== null) {
          e.textureView.writeSrv(device, handle);
        } else if (e.kind === 0 && e.buffer !== null) {
          const mark = d3Mark();
          const desc = d3Temp(D3D12_CBV_DESC_SIZE);
          mem.writeUsize(desc, 0, e.buffer.gpuAddress() + e.offset);
          mem.writeU32(desc, D3D12_CBV_DESC_BYTES, d3RoundUp(Math.max(e.size, 1), 256));
          d3DeviceCreateCbv(device.handle, desc, handle);
          d3Release(mark);
        }
      }
    }
    const samplers = this.layout.samplerEntries();
    if (samplers.length > 0) {
      const start = frame.reserveSamplers(samplers.length);
      this.samplerGpu = frame.samplerGpuStart + start * device.samplerIncrement;
      for (let i = 0; i < samplers.length; i++) {
        const layoutEntry = samplers[i];
        if (layoutEntry === undefined) continue;
        const e = this.entryFor(layoutEntry.binding);
        if (e !== null && e.sampler !== null) e.sampler.writeDescriptor(device, frame.samplerCpuStart + (start + i) * device.samplerIncrement);
      }
    }
    this.tableFrame = frame;
    this.tableGeneration = frame.generation;
  }
}

// ---- render pipeline ----------------------------------------------------------------------------------------------------

function d3PickEntry(m: D3D12ShaderModule, name: string | undefined, stage: string): string {
  if (name !== undefined && m.readyEntry(name, stage) !== undefined) return name;
  const fns = m.analyzed().entryPoints;
  let pick = "";
  let count = 0;
  for (let i = 0; i < fns.length; i++) {
    const fn = fns[i];
    if (fn === undefined || fn.stage !== stage) continue;
    count++;
    if (name !== undefined && fn.name === name) pick = fn.name;
    if (name === undefined) pick = fn.name;
  }
  if (name === undefined && count > 1) throw d3Error("shader module has several " + stage + " entry points; entryPoint is required");
  if (pick === "") throw d3Error("shader module has no " + stage + " entry point" + (name === undefined ? "" : " named '" + name + "'"));
  return pick;
}

function d3LayoutEntryFromResource(r: ResourceInfo, visibility: number): D3LayoutEntry {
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
  const e: D3LayoutEntry = { binding: r.binding, visibility, kind, bufferType: "uniform", hasDynamicOffset: false, sampleType, viewDimension, multisampled, samplerType };
  return e;
}

// DXBC for one entry point: it stays alive in the device cache. BLOB is 0 for one that was compiled before the program was built.
export interface D3Bytecode {
  blob: number;
  pointer: number;
  size: number;
  info: EntryPointInfo;
}

function d3HashText(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 4294967296;
  }
  return hash;
}

// HLSL to DXBC: the blob of the system. NAME is what the messages of the compiler call it.
export function d3CompileHlsl(code: string, entry: string, profile: string, name: string): number {
  d3Trace("D3DCompile " + profile + " " + code.length + " chars");
  const mark = d3Mark(), out = d3Temp(16);
  const status = d3Compile(d3TempString(code), code.length, d3TempString(name), 0, 0, d3TempString(entry), d3TempString(profile), 0, 0, out, out + 8);
  const errors = d3ReadHandle(out + 8);
  let log = "";
  if (errors !== 0) {
    log = d3ReadString(d3BlobPointer(errors), 0, Math.min(d3BlobSize(errors), 2000));
    d3ComRelease(errors);
  }
  if (status < 0) throw d3Error("D3DCompile rejected shader '" + name + "' entry '" + entry + "' (" + d3HresultText(status) + "):\n" + log);
  const blob = d3ReadHandle(out);
  d3Release(mark);
  return blob;
}

// The DXBC of one entry point: what was compiled before the program was built, or WGSL -> HLSL -> D3DCompile (cache keyed by the HLSL text).
function d3CompileStage(device: D3D12Device, module: D3D12ShaderModule, entry: string): D3Bytecode {
  const ready = module.readyEntry(entry, "");
  if (ready !== undefined) return device.readyBytecode(ready);
  d3Trace("hlsl " + entry);
  const result = writeHlsl(module.analyzed(), entry);
  d3Trace("hlsl done ok=" + result.ok);
  const info = result.entryPoint;
  if (!result.ok || info === null) {
    let text = "";
    for (let i = 0; i < result.diagnostics.length; i++) {
      const diagnostic = result.diagnostics[i];
      if (diagnostic !== undefined) text += "\n  " + formatDiagnostic(diagnostic);
    }
    throw d3Error("could not translate shader '" + module.label + "' to HLSL:" + text);
  }
  const key = result.profile + ":" + entry + ":" + result.code.length + ":" + d3HashText(result.code);
  const cached = device.bytecodeFor(key, result.code);
  if (cached !== null) return cached;
  const blob = d3CompileHlsl(result.code, entry, result.profile, module.label === "" ? "shader" : module.label);
  const compiled: D3Bytecode = { blob, pointer: d3BlobPointer(blob), size: d3BlobSize(blob), info };
  d3Trace("D3DCompile ok " + compiled.size + " bytes");
  device.rememberBytecode(key, result.code, compiled);
  return compiled;
}

export class D3D12RenderPipeline {
  label: string;
  handle: number;
  layout: D3D12PipelineLayout;
  autoLayouts: D3D12BindGroupLayout[];
  topology: number;
  vertexBufferCount: number;
  strides: number[];
  isAuto: boolean;
  readsVertexIndex: boolean;
  readsInstanceIndex: boolean;

  constructor(device: D3D12Device, descriptor: GPURenderPipelineDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    const vmodule = d3ShaderModuleOf(descriptor.vertex.module);
    const fragmentState = descriptor.fragment;
    const fmodule = fragmentState !== undefined ? d3ShaderModuleOf(fragmentState.module) : null;
    const vname = d3PickEntry(vmodule, descriptor.vertex.entryPoint, "vertex");
    const fname = fmodule !== null && fragmentState !== undefined ? d3PickEntry(fmodule, fragmentState.entryPoint, "fragment") : "";

    this.autoLayouts = [];
    this.isAuto = descriptor.layout === "auto";
    const vs = d3CompileStage(device, vmodule, vname);
    const fs = fmodule !== null && fname !== "" ? d3CompileStage(device, fmodule, fname) : null;
    if (descriptor.layout === "auto") {
      this.layout = this.deriveLayout(device, vs.info, fs === null ? null : fs.info);
    } else {
      this.layout = d3PipelineLayoutOf(descriptor.layout);
    }
    this.validateResources(vs.info, D3D12_STAGE_VERTEX);
    if (fs !== null) this.validateResources(fs.info, D3D12_STAGE_FRAGMENT);

    const buffers = descriptor.vertex.buffers === undefined ? [] : descriptor.vertex.buffers;
    d3Check(buffers.length <= D3D12_MAX_VERTEX_BUFFERS, "at most " + D3D12_MAX_VERTEX_BUFFERS + " vertex buffers are supported");
    this.vertexBufferCount = buffers.length;
    this.strides = [];
    for (let b = 0; b < buffers.length; b++) {
      const layoutBuffer = buffers[b];
      this.strides.push(layoutBuffer === undefined ? 0 : layoutBuffer.arrayStride);
    }
    this.readsVertexIndex = false;
    this.readsInstanceIndex = false;
    for (let i = 0; i < vs.info.inputs.length; i++) {
      const input = vs.info.inputs[i];
      if (input === undefined) continue;
      if (input.builtin === "vertex_index") this.readsVertexIndex = true;
      if (input.builtin === "instance_index") this.readsInstanceIndex = true;
      if (input.location < 0) continue;
      let have = false;
      for (let b = 0; b < buffers.length; b++) {
        const layoutBuffer = buffers[b];
        if (layoutBuffer === undefined) continue;
        for (let a = 0; a < layoutBuffer.attributes.length; a++) {
          const attribute = layoutBuffer.attributes[a];
          if (attribute !== undefined && attribute.shaderLocation === input.location) have = true;
        }
      }
      d3Check(have, "vertex shader reads @location(" + input.location + ") but no vertex attribute provides it");
    }
    const targets = fragmentState !== undefined ? fragmentState.targets : [];
    d3Check(targets.length <= 8, "at most 8 color targets are supported");
    if (fs !== null) {
      for (let i = 0; i < fs.info.outputs.length; i++) {
        const o = fs.info.outputs[i];
        if (o !== undefined && o.location >= 0) d3Check(o.location < targets.length, "fragment shader writes @location(" + o.location + ") but the pipeline has " + targets.length + " color targets");
      }
    }
    const primitive = descriptor.primitive;
    const topology = primitive !== undefined && primitive.topology !== undefined ? primitive.topology : "triangle-list";
    const cullMode = primitive !== undefined && primitive.cullMode !== undefined ? primitive.cullMode : "none";
    const frontFace = primitive !== undefined && primitive.frontFace !== undefined ? primitive.frontFace : "ccw";
    this.topology = d3Topology(topology);

    d3Trace("root signature");
    const rootSignature = this.layout.ensure();
    d3Trace("root signature ok");
    const mark = d3Mark();
    const pso = d3Temp(D3D12_PSO_DESC_SIZE);
    mem.writeUsize(pso, D3D12_PSO_ROOT_SIGNATURE, rootSignature);
    mem.writeUsize(pso, D3D12_PSO_VS, vs.pointer);
    mem.writeUsize(pso, D3D12_PSO_VS + 8, vs.size);
    if (fs !== null) {
      mem.writeUsize(pso, D3D12_PSO_PS, fs.pointer);
      mem.writeUsize(pso, D3D12_PSO_PS + 8, fs.size);
    }
    // Blend: independent per target; unused targets keep a valid default (blend off, write all).
    mem.writeU32(pso, D3D12_PSO_BLEND_ALPHA_TO_COVERAGE + 4, 1);
    for (let i = 0; i < 8; i++) {
      const o = D3D12_PSO_BLEND_TARGETS + i * D3D12_RT_BLEND_DESC_SIZE;
      mem.writeU32(pso, o + D3D12_RT_BLEND_SRC, D3D12_BLEND_ONE);
      mem.writeU32(pso, o + D3D12_RT_BLEND_DST, D3D12_BLEND_ZERO);
      mem.writeU32(pso, o + D3D12_RT_BLEND_OP, D3D12_BLEND_OP_ADD);
      mem.writeU32(pso, o + D3D12_RT_BLEND_SRC_ALPHA, D3D12_BLEND_ONE);
      mem.writeU32(pso, o + D3D12_RT_BLEND_DST_ALPHA, D3D12_BLEND_ZERO);
      mem.writeU32(pso, o + D3D12_RT_BLEND_OP_ALPHA, D3D12_BLEND_OP_ADD);
      mem.writeU32(pso, o + D3D12_RT_BLEND_LOGIC_OP, D3D12_LOGIC_OP_NOOP);
      mem.writeU8(pso, o + D3D12_RT_BLEND_WRITE_MASK, 0xf);
    }
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t === undefined) continue;
      const format = d3TextureFormat(t.format);
      d3Check(format !== 0, "unsupported color target format '" + t.format + "'");
      mem.writeU32(pso, D3D12_PSO_RTV_FORMATS + i * 4, format);
      const o = D3D12_PSO_BLEND_TARGETS + i * D3D12_RT_BLEND_DESC_SIZE;
      mem.writeU8(pso, o + D3D12_RT_BLEND_WRITE_MASK, t.writeMask === undefined ? 0xf : t.writeMask);
      const blend = t.blend;
      if (blend !== undefined) {
        const c = blend.color;
        const a = blend.alpha;
        mem.writeU32(pso, o + D3D12_RT_BLEND_ENABLE, 1);
        mem.writeU32(pso, o + D3D12_RT_BLEND_SRC, d3BlendFactor(c.srcFactor === undefined ? "one" : c.srcFactor, false));
        mem.writeU32(pso, o + D3D12_RT_BLEND_DST, d3BlendFactor(c.dstFactor === undefined ? "zero" : c.dstFactor, false));
        mem.writeU32(pso, o + D3D12_RT_BLEND_OP, d3BlendOperation(c.operation === undefined ? "add" : c.operation));
        mem.writeU32(pso, o + D3D12_RT_BLEND_SRC_ALPHA, d3BlendFactor(a.srcFactor === undefined ? "one" : a.srcFactor, true));
        mem.writeU32(pso, o + D3D12_RT_BLEND_DST_ALPHA, d3BlendFactor(a.dstFactor === undefined ? "zero" : a.dstFactor, true));
        mem.writeU32(pso, o + D3D12_RT_BLEND_OP_ALPHA, d3BlendOperation(a.operation === undefined ? "add" : a.operation));
      }
    }
    mem.writeU32(pso, D3D12_PSO_SAMPLE_MASK, 0xffffffff);
    // Rasterizer (the WebGPU descriptor has no depth bias or depth clamp here; depth clip stays on).
    mem.writeU32(pso, D3D12_PSO_RASTERIZER + D3D12_RASTERIZER_FILL, D3D12_FILL_MODE_SOLID);
    mem.writeU32(pso, D3D12_PSO_RASTERIZER + D3D12_RASTERIZER_CULL, cullMode === "front" ? D3D12_CULL_MODE_FRONT : cullMode === "back" ? D3D12_CULL_MODE_BACK : D3D12_CULL_MODE_NONE);
    mem.writeU32(pso, D3D12_PSO_RASTERIZER + D3D12_RASTERIZER_FRONT_CCW, frontFace === "ccw" ? 1 : 0);
    mem.writeU32(pso, D3D12_PSO_RASTERIZER + D3D12_RASTERIZER_DEPTH_CLIP, 1);
    // Depth/stencil: the render pass of this API has no depth attachment; keep the state disabled but valid.
    mem.writeU32(pso, D3D12_PSO_DEPTH_STENCIL + 4, 1);
    mem.writeU32(pso, D3D12_PSO_DEPTH_STENCIL + 8, 2);
    mem.writeU8(pso, D3D12_PSO_DEPTH_STENCIL + 16, 0xff);
    mem.writeU8(pso, D3D12_PSO_DEPTH_STENCIL + 17, 0xff);
    for (let face = 0; face < 2; face++) {
      const o = D3D12_PSO_DEPTH_STENCIL + 20 + face * 16;
      mem.writeU32(pso, o, 1);
      mem.writeU32(pso, o + 4, 1);
      mem.writeU32(pso, o + 8, 1);
      mem.writeU32(pso, o + 12, 8);
    }
    // Input layout.
    let attributeCount = 0;
    for (let b = 0; b < buffers.length; b++) {
      const layoutBuffer = buffers[b];
      if (layoutBuffer !== undefined) attributeCount += layoutBuffer.attributes.length;
    }
    const elements = d3Temp(attributeCount * D3D12_INPUT_ELEMENT_DESC_SIZE + 32);
    const semantic = d3TempString("TEXCOORD");
    let ai = 0;
    for (let b = 0; b < buffers.length; b++) {
      const layoutBuffer = buffers[b];
      if (layoutBuffer === undefined) continue;
      for (let a = 0; a < layoutBuffer.attributes.length; a++) {
        const attribute = layoutBuffer.attributes[a];
        if (attribute === undefined) continue;
        const format = d3VertexFormat(attribute.format);
        d3Check(format !== 0, "unsupported vertex format '" + attribute.format + "'");
        const o = ai * D3D12_INPUT_ELEMENT_DESC_SIZE;
        mem.writeUsize(elements, o + D3D12_INPUT_ELEMENT_NAME, semantic);
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_INDEX, attribute.shaderLocation);
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_FORMAT, format);
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_SLOT, b);
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_OFFSET, attribute.offset);
        const instance = layoutBuffer.stepMode === "instance";
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_CLASS, instance ? D3D12_INPUT_CLASSIFICATION_PER_INSTANCE : D3D12_INPUT_CLASSIFICATION_PER_VERTEX);
        mem.writeU32(elements, o + D3D12_INPUT_ELEMENT_RATE, instance ? 1 : 0);
        ai++;
      }
    }
    mem.writeUsize(pso, D3D12_PSO_INPUT_LAYOUT, elements);
    mem.writeU32(pso, D3D12_PSO_INPUT_LAYOUT + 8, attributeCount);
    mem.writeU32(pso, D3D12_PSO_TOPOLOGY_TYPE, d3TopologyType(topology));
    mem.writeU32(pso, D3D12_PSO_RENDER_TARGET_COUNT, targets.length);
    mem.writeU32(pso, D3D12_PSO_DSV_FORMAT, 0);
    mem.writeU32(pso, D3D12_PSO_SAMPLE_COUNT, 1);
    const name = device.pipelines.handle === 0 ? "" : d3PipelineName(pso, elements, attributeCount * D3D12_INPUT_ELEMENT_DESC_SIZE);
    this.handle = device.pipelines.load(name, pso);
    if (this.handle === 0) {
      const out = d3Temp(8);
      d3Trace("CreateGraphicsPipelineState");
      d3Hr(d3DeviceCreateGraphicsPipelineState(device.handle, pso, d3TempGuid(IID_ID3D12_PIPELINE_STATE), out), "ID3D12Device::CreateGraphicsPipelineState ('" + this.label + "')");
      this.handle = d3ReadHandle(out);
      device.pipelines.store(name, this.handle);
    }
    device.owned.push(this.handle);
    d3Release(mark);
  }

  deriveLayout(device: D3D12Device, vs: EntryPointInfo, fs: EntryPointInfo | null): D3D12PipelineLayout {
    const groups: D3D12BindGroupLayout[] = [];
    const add = (ep: EntryPointInfo, stageBit: number): void => {
      for (let k = 0; k < ep.resources.length; k++) {
        const res = ep.resources[k];
        if (res === undefined) continue;
        while (groups.length <= res.group) groups.push(new D3D12BindGroupLayout(device, { entries: [] }));
        const g = groups[res.group];
        if (g === undefined) continue;
        let existing: D3LayoutEntry | null = null;
        for (let q = 0; q < g.entries.length; q++) {
          const candidate = g.entries[q];
          if (candidate !== undefined && candidate.binding === res.binding) existing = candidate;
        }
        if (existing !== null) existing.visibility = existing.visibility | stageBit;
        else g.entries.push(d3LayoutEntryFromResource(res, stageBit));
      }
    };
    add(vs, D3D12_STAGE_VERTEX);
    if (fs !== null) add(fs, D3D12_STAGE_FRAGMENT);
    this.autoLayouts = groups;
    return new D3D12PipelineLayout(device, groups, "auto");
  }

  validateResources(info: EntryPointInfo, stageBit: number): void {
    for (let i = 0; i < info.resources.length; i++) {
      const r = info.resources[i];
      if (r === undefined) continue;
      const found = this.layout.findEntry(r.group, r.binding);
      if (found === null) throw d3Error("shader uses @group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') which the pipeline layout does not define");
      const want = r.kind === "uniform-buffer" ? 0 : r.kind === "texture" ? 1 : 2;
      d3Check(found.kind === want, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') has a different resource type in the layout");
      d3Check((found.visibility & stageBit) !== 0, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') is not visible to this shader stage in the layout");
    }
  }

  getBindGroupLayout(index: number): D3D12BindGroupLayout {
    const layout = this.layout.bindGroupLayouts[index];
    if (index < 0 || layout === undefined) throw d3Error("bind group layout " + index + " does not exist");
    return layout;
  }
}

// ---- frames (one command encoder's allocator, list and descriptor heaps) --------------------------------------------------

export class D3D12Frame {
  allocator: number;
  list: number;
  resourceHeap: number;
  samplerHeap: number;
  resourceCpuStart: number;
  resourceGpuStart: number;
  samplerCpuStart: number;
  samplerGpuStart: number;
  resourceTop: number;
  samplerTop: number;
  // Increments every time the frame is recycled: descriptors written for an older generation are stale.
  generation: number;
  surfaces: D3D12Surface[];

  constructor(device: D3D12Device) {
    this.generation = 0;
    this.resourceTop = 0;
    this.samplerTop = 0;
    this.surfaces = [];
    const mark = d3Mark();
    const out = d3Temp(8);
    d3Hr(d3DeviceCreateCommandAllocator(device.handle, D3D12_COMMAND_LIST_TYPE_DIRECT, d3TempGuid(IID_ID3D12_COMMAND_ALLOCATOR), out), "CreateCommandAllocator");
    this.allocator = d3ReadHandle(out);
    d3Hr(d3DeviceCreateCommandList(device.handle, 0, D3D12_COMMAND_LIST_TYPE_DIRECT, this.allocator, 0, d3TempGuid(IID_ID3D12_GRAPHICS_COMMAND_LIST), out), "CreateCommandList");
    this.list = d3ReadHandle(out);
    this.resourceHeap = d3CreateHeap(device, D3D12_DESCRIPTOR_HEAP_CBV_SRV_UAV, D3D12_FRAME_SRV_SLOTS, true);
    this.samplerHeap = d3CreateHeap(device, D3D12_DESCRIPTOR_HEAP_SAMPLER, D3D12_FRAME_SAMPLER_SLOTS, true);
    this.resourceCpuStart = d3HeapCpuHandle(this.resourceHeap);
    this.resourceGpuStart = d3HeapGpuHandle(this.resourceHeap);
    this.samplerCpuStart = d3HeapCpuHandle(this.samplerHeap);
    this.samplerGpuStart = d3HeapGpuHandle(this.samplerHeap);
    d3Release(mark);
  }

  // Back to a fresh recording state (the GPU is done with everything this frame submitted).
  recycle(): void {
    d3Hr(d3AllocatorReset(this.allocator), "ID3D12CommandAllocator::Reset");
    d3Hr(d3ListReset(this.list, this.allocator, 0), "ID3D12GraphicsCommandList::Reset");
    this.resourceTop = 0;
    this.samplerTop = 0;
    this.surfaces = [];
    this.generation++;
  }

  reserveResources(count: number): number {
    d3Check(this.resourceTop + count <= D3D12_FRAME_SRV_SLOTS, "a command encoder used more than " + D3D12_FRAME_SRV_SLOTS + " buffer/texture descriptors");
    const start = this.resourceTop;
    this.resourceTop += count;
    return start;
  }

  reserveSamplers(count: number): number {
    d3Check(this.samplerTop + count <= D3D12_FRAME_SAMPLER_SLOTS, "a command encoder used more than " + D3D12_FRAME_SAMPLER_SLOTS + " sampler descriptors");
    const start = this.samplerTop;
    this.samplerTop += count;
    return start;
  }

  destroy(): void {
    d3ComRelease(this.resourceHeap);
    d3ComRelease(this.samplerHeap);
    d3ComRelease(this.list);
    d3ComRelease(this.allocator);
  }
}

function d3CreateHeap(device: D3D12Device, type: number, count: number, shaderVisible: boolean): number {
  const mark = d3Mark();
  const desc = d3Temp(D3D12_DESCRIPTOR_HEAP_DESC_SIZE);
  mem.writeU32(desc, 0, type);
  mem.writeU32(desc, 4, count);
  mem.writeU32(desc, 8, shaderVisible ? D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE : 0);
  const out = d3Temp(8);
  d3Hr(d3DeviceCreateDescriptorHeap(device.handle, desc, d3TempGuid(IID_ID3D12_DESCRIPTOR_HEAP), out), "CreateDescriptorHeap");
  const heap = d3ReadHandle(out);
  d3Release(mark);
  return heap;
}

// The heap getters return a struct: C-style bindings take the result slot after `this` (see d3d.ts).
function d3HeapCpuHandle(heap: number): number {
  const mark = d3Mark();
  const slot = d3Temp(16);
  d3HeapCpuStart(heap, slot);
  const value = mem.readUsize(slot, 0);
  d3Release(mark);
  return value;
}

function d3HeapGpuHandle(heap: number): number {
  const mark = d3Mark();
  const slot = d3Temp(16);
  d3HeapGpuStart(heap, slot);
  const value = mem.readUsize(slot, 0);
  d3Release(mark);
  return value;
}

// ---- command encoding ------------------------------------------------------------------------------------------------------

export class D3D12CommandBuffer {
  label: string;
  frame: D3D12Frame;
  surfaces: D3D12Surface[];
  submitted: boolean;

  constructor(frame: D3D12Frame, surfaces: D3D12Surface[]) {
    this.label = "";
    this.frame = frame;
    this.surfaces = surfaces;
    this.submitted = false;
  }
}

export class D3D12RenderPassEncoder {
  label: string;
  parent: D3D12CommandEncoder;
  list: number;
  pipeline: D3D12RenderPipeline | null;
  bindGroups: (D3D12BindGroup | null)[];
  dynamicOffsets: number[][];
  dirtyGroups: boolean[];
  vertexBuffers: (D3D12Buffer | null)[];
  vertexOffsets: number[];
  vertexSizes: number[];
  vertexDirty: boolean;
  indexBuffer: D3D12Buffer | null;
  indexFormat: string;
  indexOffset: number;
  indexSize: number;
  ended: boolean;

  constructor(parent: D3D12CommandEncoder) {
    this.label = "";
    this.parent = parent;
    this.list = parent.frame.list;
    this.pipeline = null;
    this.bindGroups = [null, null, null, null];
    this.dynamicOffsets = [[], [], [], []];
    this.dirtyGroups = [false, false, false, false];
    this.vertexBuffers = [null, null, null, null, null, null, null, null];
    this.vertexOffsets = [0, 0, 0, 0, 0, 0, 0, 0];
    this.vertexSizes = [0, 0, 0, 0, 0, 0, 0, 0];
    this.vertexDirty = false;
    this.indexBuffer = null;
    this.indexFormat = "uint32";
    this.indexOffset = 0;
    this.indexSize = 0;
    this.ended = false;
  }

  setPipeline(pipeline: GPURenderPipeline): void {
    d3Check(!this.ended, "render pass has ended");
    const p = d3PipelineOf(pipeline);
    this.pipeline = p;
    d3ListSetRootSignature(this.list, p.layout.ensure());
    d3ListSetPipeline(this.list, p.handle);
    d3ListSetTopology(this.list, p.topology);
    for (let g = 0; g < D3D12_MAX_BIND_GROUPS; g++) this.dirtyGroups[g] = true;
    this.vertexDirty = true;
  }

  setBindGroup(index: number, bindGroup: GPUBindGroup, dynamicOffsets?: number[]): void {
    d3Check(!this.ended, "render pass has ended");
    d3Check(index >= 0 && index < D3D12_MAX_BIND_GROUPS, "bind group index " + index + " is out of range");
    this.bindGroups[index] = d3BindGroupOf(bindGroup);
    this.dynamicOffsets[index] = dynamicOffsets === undefined ? [] : dynamicOffsets;
    this.dirtyGroups[index] = true;
  }

  setVertexBuffer(slot: number, buffer: GPUBuffer, offset?: number, size?: number): void {
    d3Check(!this.ended, "render pass has ended");
    d3Check(slot >= 0 && slot < D3D12_MAX_VERTEX_BUFFERS, "vertex buffer slot " + slot + " is out of range");
    const b = d3BufferOf(buffer);
    d3Check((b.usage & D3D12_BUFFER_USAGE_VERTEX) !== 0, "buffer lacks VERTEX usage");
    const start = offset === undefined ? 0 : offset;
    this.vertexBuffers[slot] = b;
    this.vertexOffsets[slot] = start;
    this.vertexSizes[slot] = size === undefined ? b.size - start : size;
    this.vertexDirty = true;
  }

  setIndexBuffer(buffer: GPUBuffer, format: GPUIndexFormat, offset?: number, size?: number): void {
    d3Check(!this.ended, "render pass has ended");
    const b = d3BufferOf(buffer);
    d3Check((b.usage & D3D12_BUFFER_USAGE_INDEX) !== 0, "buffer lacks INDEX usage");
    this.indexBuffer = b;
    this.indexFormat = format;
    this.indexOffset = offset === undefined ? 0 : offset;
    this.indexSize = size === undefined ? b.size - this.indexOffset : size;
    const mark = d3Mark();
    const view = d3Temp(D3D12_INDEX_BUFFER_VIEW_SIZE);
    mem.writeUsize(view, 0, b.gpuAddress() + this.indexOffset);
    mem.writeU32(view, D3D12_INDEX_BUFFER_VIEW_BYTES, this.indexSize);
    mem.writeU32(view, D3D12_INDEX_BUFFER_VIEW_FORMAT, format === "uint16" ? 57 : 42);
    d3ListSetIndexBuffer(this.list, view);
    d3Release(mark);
  }

  setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void {
    d3Check(!this.ended, "render pass has ended");
    const mark = d3Mark();
    const v = d3Temp(D3D12_VIEWPORT_SIZE);
    mem.writeF32(v, 0, x);
    mem.writeF32(v, 4, y);
    mem.writeF32(v, 8, width);
    mem.writeF32(v, 12, height);
    mem.writeF32(v, 16, minDepth);
    mem.writeF32(v, 20, maxDepth);
    d3ListSetViewports(this.list, 1, v);
    d3Release(mark);
  }

  setScissorRect(x: number, y: number, width: number, height: number): void {
    d3Check(!this.ended, "render pass has ended");
    const mark = d3Mark();
    const r = d3Temp(D3D12_RECT_SIZE);
    mem.writeI32(r, 0, x);
    mem.writeI32(r, 4, y);
    mem.writeI32(r, 8, x + width);
    mem.writeI32(r, 12, y + height);
    d3ListSetScissors(this.list, 1, r);
    d3Release(mark);
  }

  setBlendConstant(color: GPUColor): void {
    const mark = d3Mark();
    const c = d3Temp(16);
    mem.writeF32(c, 0, color.r);
    mem.writeF32(c, 4, color.g);
    mem.writeF32(c, 8, color.b);
    mem.writeF32(c, 12, color.a);
    d3ListSetBlendFactor(this.list, c);
    d3Release(mark);
  }

  // Binds what the next draw needs: dirty bind groups (descriptor tables and root CBVs) and the vertex buffers.
  flush(): D3D12RenderPipeline {
    const pipeline = this.pipeline;
    if (pipeline === null) throw d3Error("no render pipeline is set");
    const device = this.parent.device;
    for (let g = 0; g < pipeline.layout.bindGroupLayouts.length; g++) {
      if (!this.dirtyGroups[g]) continue;
      const bindGroup = this.bindGroups[g];
      if (bindGroup === null || bindGroup === undefined) throw d3Error("bind group " + g + " is not set");
      this.applyGroup(device, pipeline, g, bindGroup);
      this.dirtyGroups[g] = false;
    }
    if (this.vertexDirty) {
      const count = pipeline.vertexBufferCount;
      if (count > 0) {
        const mark = d3Mark();
        const views = d3Temp(count * D3D12_VERTEX_BUFFER_VIEW_SIZE);
        for (let i = 0; i < count; i++) {
          const buffer = this.vertexBuffers[i];
          if (buffer === null || buffer === undefined) throw d3Error("vertex buffer slot " + i + " is not set");
          const o = i * D3D12_VERTEX_BUFFER_VIEW_SIZE;
          mem.writeUsize(views, o, buffer.gpuAddress() + this.vertexOffsets[i]);
          mem.writeU32(views, o + D3D12_VERTEX_BUFFER_VIEW_BYTES, this.vertexSizes[i]);
          mem.writeU32(views, o + D3D12_VERTEX_BUFFER_VIEW_STRIDE, pipeline.strides[i]);
        }
        d3ListSetVertexBuffers(this.list, 0, count, views);
        d3Release(mark);
      }
      this.vertexDirty = false;
    }
    return pipeline;
  }

  applyGroup(device: D3D12Device, pipeline: D3D12RenderPipeline, group: number, bindGroup: D3D12BindGroup): void {
    const layout = pipeline.layout.bindGroupLayouts[group];
    const slots = pipeline.layout.slots[group];
    if (layout === undefined || slots === undefined) throw d3Error("bind group " + group + " is not part of the pipeline layout");
    d3Check(bindGroup.layout === layout || bindGroup.layout.entries.length === layout.entries.length, "bind group " + group + " does not match the layout of the pipeline");
    const frame = this.parent.frame;
    bindGroup.prepare(device, frame);
    // Textures are sampled in PIXEL_SHADER_RESOURCE; barriers are legal between draws of a pass.
    for (let i = 0; i < bindGroup.entries.length; i++) {
      const e = bindGroup.entries[i];
      if (e !== undefined && e.textureView !== null) e.textureView.texture.useState(this.list, D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE);
    }
    if (slots.resourceTable >= 0) d3ListSetRootTable(this.list, slots.resourceTable, bindGroup.resourceGpu);
    if (slots.samplerTable >= 0) d3ListSetRootTable(this.list, slots.samplerTable, bindGroup.samplerGpu);
    const dynamic = layout.dynamicEntries();
    const offsets = this.dynamicOffsets[group];
    d3Check(offsets !== undefined && offsets.length >= dynamic.length, "bind group " + group + " needs " + dynamic.length + " dynamic offsets");
    for (let i = 0; i < dynamic.length; i++) {
      const le = dynamic[i];
      if (le === undefined || offsets === undefined) continue;
      const e = bindGroup.entryFor(le.binding);
      if (e === null || e.buffer === null) throw d3Error("binding " + le.binding + " has no buffer");
      const extra = offsets[i];
      const offset = extra === undefined ? 0 : extra;
      d3Check(offset % 256 === 0, "dynamic offsets must be a multiple of 256");
      d3Check(e.offset + offset + e.size <= e.buffer.size, "dynamic offset exceeds the buffer");
      d3ListSetRootCbv(this.list, slots.dynamicCbvs[i], e.buffer.gpuAddress() + e.offset + offset);
    }
  }

  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void {
    d3Check(!this.ended, "render pass has ended");
    const pipeline = this.flush();
    const first = firstVertex === undefined ? 0 : firstVertex;
    const firstInst = firstInstance === undefined ? 0 : firstInstance;
    d3Check(!(pipeline.readsInstanceIndex && firstInst !== 0), "firstInstance is not supported when the vertex shader reads @builtin(instance_index): SV_InstanceID does not include StartInstanceLocation");
    d3ListDraw(this.list, vertexCount, instanceCount === undefined ? 1 : instanceCount, first, firstInst);
  }

  drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void {
    d3Check(!this.ended, "render pass has ended");
    d3Check(this.indexBuffer !== null, "no index buffer is set");
    const pipeline = this.flush();
    const base = baseVertex === undefined ? 0 : baseVertex;
    const firstInst = firstInstance === undefined ? 0 : firstInstance;
    d3Check(!(pipeline.readsVertexIndex && base !== 0), "baseVertex is not supported when the vertex shader reads @builtin(vertex_index): SV_VertexID does not include BaseVertexLocation");
    d3Check(!(pipeline.readsInstanceIndex && firstInst !== 0), "firstInstance is not supported when the vertex shader reads @builtin(instance_index): SV_InstanceID does not include StartInstanceLocation");
    d3ListDrawIndexed(this.list, indexCount, instanceCount === undefined ? 1 : instanceCount, firstIndex === undefined ? 0 : firstIndex, base, firstInst);
  }

  end(): void {
    d3Check(!this.ended, "render pass has already ended");
    this.ended = true;
  }
}

export class D3D12CommandEncoder {
  label: string;
  device: D3D12Device;
  frame: D3D12Frame;
  surfaces: D3D12Surface[];
  surfaceTextures: D3D12Texture[];
  finished: boolean;

  constructor(device: D3D12Device, descriptor?: GPUObjectDescriptorBase) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.device = device;
    this.surfaces = [];
    this.surfaceTextures = [];
    this.finished = false;
    this.frame = device.takeFrame();
  }

  beginRenderPass(descriptor: GPURenderPassDescriptor): D3D12RenderPassEncoder {
    d3Check(!this.finished, "command encoder is finished");
    const attachments = descriptor.colorAttachments;
    d3Check(attachments.length > 0, "a render pass needs at least one color attachment");
    d3Check(attachments.length <= 8, "at most 8 color attachments are supported");
    const list = this.frame.list;
    const device = this.device;
    const mark = d3Mark();
    const handles = d3Temp(attachments.length * 8);
    const clears = d3Temp(16);
    let width = 0;
    let height = 0;
    for (let i = 0; i < attachments.length; i++) {
      const a = attachments[i];
      if (a === undefined) continue;
      const view = d3TextureViewOf(a.view);
      const tex = view.texture;
      d3Check((tex.usage & 16) !== 0, "render pass attachment " + i + " lacks RENDER_ATTACHMENT usage");
      d3Check(view.dimension === "2d" && view.baseLayer === 0 && view.mips === 1, "render pass attachment " + i + " must be a single 2d mip level");
      tex.useState(list, D3D12_RESOURCE_STATE_RENDER_TARGET);
      if (tex.surface !== null && this.surfaces.indexOf(tex.surface) < 0) this.surfaces.push(tex.surface);
      if (tex.surface !== null && this.surfaceTextures.indexOf(tex) < 0) this.surfaceTextures.push(tex);
      const handle = device.nextRtvHandle();
      const desc = d3Temp(D3D12_RTV_DESC_SIZE);
      mem.writeU32(desc, D3D12_RTV_DESC_FORMAT, tex.dxgiFormat);
      mem.writeU32(desc, D3D12_RTV_DESC_DIMENSION, D3D12_RTV_DIMENSION_TEXTURE2D);
      mem.writeU32(desc, D3D12_RTV_DESC_MIP_SLICE, view.baseMip);
      d3DeviceCreateRtv(device.handle, tex.resource, desc, handle);
      mem.writeUsize(handles, i * 8, handle);
      if (i === 0) {
        width = view.width;
        height = view.height;
      }
    }
    d3ListSetRenderTargets(list, attachments.length, handles, 0, 0);
    for (let i = 0; i < attachments.length; i++) {
      const a = attachments[i];
      if (a === undefined || a.loadOp !== "clear") continue;
      const c = a.clearValue;
      mem.writeF32(clears, 0, c === undefined ? 0 : c.r);
      mem.writeF32(clears, 4, c === undefined ? 0 : c.g);
      mem.writeF32(clears, 8, c === undefined ? 0 : c.b);
      mem.writeF32(clears, 12, c === undefined ? 0 : c.a);
      d3ListClearRtv(list, mem.readUsize(handles, i * 8), clears, 0, 0);
    }
    // Both shader-visible heaps of the frame, then the defaults: the whole attachment.
    const heaps = d3Temp(16);
    mem.writeUsize(heaps, 0, this.frame.resourceHeap);
    mem.writeUsize(heaps, 8, this.frame.samplerHeap);
    d3ListSetHeaps(list, 2, heaps);
    const viewport = d3Temp(D3D12_VIEWPORT_SIZE);
    mem.writeF32(viewport, 8, width);
    mem.writeF32(viewport, 12, height);
    mem.writeF32(viewport, 20, 1);
    d3ListSetViewports(list, 1, viewport);
    const scissor = d3Temp(D3D12_RECT_SIZE);
    mem.writeI32(scissor, 8, width);
    mem.writeI32(scissor, 12, height);
    d3ListSetScissors(list, 1, scissor);
    d3Release(mark);
    return new D3D12RenderPassEncoder(this);
  }

  copyBufferToBuffer(source: GPUBuffer, sourceOffset: number, destination: GPUBuffer, destinationOffset: number, size: number): void {
    d3Check(!this.finished, "command encoder is finished");
    const src = d3BufferOf(source);
    const dst = d3BufferOf(destination);
    d3Check((src.usage & D3D12_BUFFER_USAGE_COPY_SRC) !== 0, "copy source buffer lacks COPY_SRC usage");
    d3Check((dst.usage & D3D12_BUFFER_USAGE_COPY_DST) !== 0, "copy destination buffer lacks COPY_DST usage");
    d3Check(size % 4 === 0 && sourceOffset % 4 === 0 && destinationOffset % 4 === 0, "buffer copies must be 4-byte aligned");
    d3Check(dst.raw.readback, "the Direct3D 12 backend only supports GPU copies into MAP_READ buffers (the others live in upload heaps, which the GPU cannot write)");
    d3Check(!src.raw.readback, "the Direct3D 12 backend cannot copy out of a MAP_READ buffer");
    d3ListCopyBuffer(this.frame.list, dst.raw.resource, destinationOffset, src.raw.resource, sourceOffset, size);
  }

  // A placed-footprint copy location over `buffer` (the caller writes the subresource side separately).
  bufferLocation(buffer: D3D12Buffer, offset: number, format: GPUTextureFormat, dxgiFormat: number, width: number, height: number, depth: number, bytesPerRow: number): number {
    d3Check(offset % D3D12_PLACEMENT_ALIGNMENT === 0, "buffer offsets of texture copies must be a multiple of 512 on the Direct3D 12 backend");
    const bpt = d3BytesPerTexel(format);
    d3Check(bytesPerRow >= width * bpt, "bytesPerRow is smaller than one row of texels");
    d3Check(bytesPerRow % D3D12_ROW_PITCH_ALIGNMENT === 0, "bytesPerRow must be a multiple of 256 for texture copies");
    const location = d3Temp(D3D12_TEXTURE_COPY_LOCATION_SIZE);
    mem.writeUsize(location, D3D12_TEXTURE_COPY_LOCATION_RESOURCE, buffer.raw.resource);
    mem.writeU32(location, D3D12_TEXTURE_COPY_LOCATION_TYPE, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT);
    mem.writeUsize(location, D3D12_TEXTURE_COPY_LOCATION_FOOTPRINT, offset);
    mem.writeU32(location, D3D12_TEXTURE_COPY_FOOTPRINT_FORMAT, dxgiFormat);
    mem.writeU32(location, D3D12_TEXTURE_COPY_FOOTPRINT_WIDTH, width);
    mem.writeU32(location, D3D12_TEXTURE_COPY_FOOTPRINT_HEIGHT, height);
    mem.writeU32(location, D3D12_TEXTURE_COPY_FOOTPRINT_DEPTH, depth);
    mem.writeU32(location, D3D12_TEXTURE_COPY_FOOTPRINT_ROW_PITCH, bytesPerRow);
    return location;
  }

  copyTextureToBuffer(source: GPUImageCopyTexture, destination: GPUImageCopyBuffer, copySize: GPUExtent3D): void {
    d3Check(!this.finished, "command encoder is finished");
    const tex = d3TextureOf(source.texture);
    const buf = d3BufferOf(destination.buffer);
    d3Check((tex.usage & 1) !== 0, "copy source texture lacks COPY_SRC usage");
    d3Check((buf.usage & D3D12_BUFFER_USAGE_COPY_DST) !== 0, "copy destination buffer lacks COPY_DST usage");
    d3Check(buf.raw.readback, "the Direct3D 12 backend only supports texture copies into MAP_READ buffers");
    const w = d3ExtentWidth(copySize);
    const h = d3ExtentHeight(copySize);
    const d = d3ExtentDepth(copySize);
    const origin = source.origin === undefined ? null : source.origin;
    const ox = origin !== null && origin.x !== undefined ? origin.x : 0;
    const oy = origin !== null && origin.y !== undefined ? origin.y : 0;
    const oz = origin !== null && origin.z !== undefined ? origin.z : 0;
    const mip = source.mipLevel === undefined ? 0 : source.mipLevel;
    const mark = d3Mark();
    const dst = this.bufferLocation(buf, destination.offset === undefined ? 0 : destination.offset, tex.format, tex.dxgiFormat, w, h, d, destination.bytesPerRow);
    const src = d3Temp(D3D12_TEXTURE_COPY_LOCATION_SIZE);
    mem.writeUsize(src, D3D12_TEXTURE_COPY_LOCATION_RESOURCE, tex.resource);
    mem.writeU32(src, D3D12_TEXTURE_COPY_LOCATION_TYPE, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX);
    mem.writeU32(src, D3D12_TEXTURE_COPY_LOCATION_SUBRESOURCE, tex.dimension === "3d" ? mip : tex.subresource(mip, oz));
    const box = d3Temp(24);
    mem.writeU32(box, 0, ox);
    mem.writeU32(box, 4, oy);
    mem.writeU32(box, 8, tex.dimension === "3d" ? oz : 0);
    mem.writeU32(box, 12, ox + w);
    mem.writeU32(box, 16, oy + h);
    mem.writeU32(box, 20, tex.dimension === "3d" ? oz + d : 1);
    tex.useState(this.frame.list, D3D12_RESOURCE_STATE_COPY_SOURCE);
    d3ListCopyTexture(this.frame.list, dst, 0, 0, 0, src, box);
    d3Release(mark);
  }

  copyBufferToTexture(source: GPUImageCopyBuffer, destination: GPUImageCopyTexture, copySize: GPUExtent3D): void {
    d3Check(!this.finished, "command encoder is finished");
    const tex = d3TextureOf(destination.texture);
    const buf = d3BufferOf(source.buffer);
    d3Check((tex.usage & 2) !== 0, "copy destination texture lacks COPY_DST usage");
    d3Check((buf.usage & D3D12_BUFFER_USAGE_COPY_SRC) !== 0, "copy source buffer lacks COPY_SRC usage");
    d3Check(!buf.raw.readback, "the Direct3D 12 backend cannot copy out of a MAP_READ buffer");
    const w = d3ExtentWidth(copySize);
    const h = d3ExtentHeight(copySize);
    const d = d3ExtentDepth(copySize);
    const origin = destination.origin === undefined ? null : destination.origin;
    const ox = origin !== null && origin.x !== undefined ? origin.x : 0;
    const oy = origin !== null && origin.y !== undefined ? origin.y : 0;
    const oz = origin !== null && origin.z !== undefined ? origin.z : 0;
    const mip = destination.mipLevel === undefined ? 0 : destination.mipLevel;
    const mark = d3Mark();
    const src = this.bufferLocation(buf, source.offset === undefined ? 0 : source.offset, tex.format, tex.dxgiFormat, w, h, d, source.bytesPerRow);
    const dst = d3Temp(D3D12_TEXTURE_COPY_LOCATION_SIZE);
    mem.writeUsize(dst, D3D12_TEXTURE_COPY_LOCATION_RESOURCE, tex.resource);
    mem.writeU32(dst, D3D12_TEXTURE_COPY_LOCATION_TYPE, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX);
    mem.writeU32(dst, D3D12_TEXTURE_COPY_LOCATION_SUBRESOURCE, tex.dimension === "3d" ? mip : tex.subresource(mip, oz));
    tex.useState(this.frame.list, D3D12_RESOURCE_STATE_COPY_DEST);
    d3ListCopyTexture(this.frame.list, dst, ox, oy, tex.dimension === "3d" ? oz : 0, src, 0);
    d3Release(mark);
  }

  finish(): D3D12CommandBuffer {
    d3Check(!this.finished, "command encoder is already finished");
    this.finished = true;
    // A surface image must be presentable at the end of the list.
    for (let i = 0; i < this.surfaceTextures.length; i++) {
      const tex = this.surfaceTextures[i];
      if (tex !== undefined) tex.useState(this.frame.list, D3D12_RESOURCE_STATE_PRESENT);
    }
    d3Hr(d3ListClose(this.frame.list), "ID3D12GraphicsCommandList::Close");
    this.frame.surfaces = this.surfaces;
    return new D3D12CommandBuffer(this.frame, this.surfaces);
  }
}

// ---- queue ---------------------------------------------------------------------------------------------------------------------

export class D3D12Queue {
  label: string;
  handle: number;
  device: D3D12Device;
  fence: number;
  event: number;
  // The last value signaled on the fence and the one the pending submission waits for.
  signaled: number;
  // What the one submission that may be in flight holds (see completePending).
  flying: D3D12Frame[];
  pendingValue: number;
  // The texture writes since the last submit, in a list of their own that goes right before the next one, and where their texels wait: in the
  // last of `stages`, up to `stageUsed`. `staged`: the bytes of all of them.
  uploads: D3D12Frame | null;
  stages: D3D12RawBuffer[];
  stageUsed: number;
  staged: number;

  constructor(device: D3D12Device, handle: number, fence: number, event: number) {
    this.label = "";
    this.device = device;
    this.handle = handle;
    this.fence = fence;
    this.event = event;
    this.signaled = 0;
    this.flying = [];
    this.pendingValue = 0;
    this.uploads = null;
    this.stages = [];
    this.stageUsed = 0;
    this.staged = 0;
  }

  // Blocks until the GPU has passed fence value `value` (finite wait: a hang is an error, not a freeze).
  waitFor(value: number): void {
    if (d3FenceCompleted(this.fence) < value) {
      d3Hr(d3FenceSetEvent(this.fence, value, this.event), "ID3D12Fence::SetEventOnCompletion");
      if (!d3WaitEvent(this.event, D3D12_WAIT_MILLIS)) throw d3Error("the GPU did not finish within " + D3D12_WAIT_MILLIS / 1000 + " seconds");
    }
    // A removed device signals its fences with the maximum value (so the wait above returns at once): surface the cause
    // instead of letting the caller read stale memory.
    const removed = d3DeviceRemovedReason(this.device.handle);
    if (removed !== 0) throw d3Error("the device was removed (" + d3HresultText(removed) + ")");
  }

  // Signals the fence after everything queued so far; returns the value to wait for.
  signal(): number {
    this.signaled++;
    d3Hr(d3QueueSignal(this.handle, this.fence, this.signaled), "ID3D12CommandQueue::Signal");
    return this.signaled;
  }

  // Waits for the submission in flight, if any, and recycles what it held. Cheap when nothing is pending.
  completePending(): void {
    if (this.flying.length === 0) return;
    const held = this.flying;
    this.flying = [];
    this.waitFor(this.pendingValue);
    for (const frame of held) this.device.giveFrame(frame);
    if (this.uploads === null) this.restStages(D3D12_STAGE_KEPT);
  }
  // The same, with the texture writes that no submit took yet: for what must find the GPU with nothing left to do.
  settle(): void {
    this.sendUploads();
    this.completePending();
  }

  // Where BYTES of texels go until the GPU copies them: the offset in the last of `stages`. Opens the list of the writes if there is none.
  private stageRoom(bytes: number): number {
    if (this.uploads !== null && this.staged + bytes > D3D12_STAGED_MOST) this.sendUploads();
    if (this.uploads === null) {
      // The stages are free once the submission that read them is over.
      this.completePending();
      this.uploads = this.device.takeFrame();
      this.stageUsed = 0;
      this.staged = 0;
    }
    this.staged += bytes;
    const last = this.stages[this.stages.length - 1], at = d3RoundUp(this.stageUsed, D3D12_PLACEMENT_ALIGNMENT);
    if (last !== undefined && at + bytes <= last.size) {
      this.stageUsed = at + bytes;
      return at;
    }
    this.stages.push(new D3D12RawBuffer(this.device, Math.max(bytes, last === undefined ? D3D12_STAGE_FIRST : Math.min(last.size * 2, D3D12_STAGE_KEPT)), false));
    this.stageUsed = bytes;
    return 0;
  }
  // Lets the stages go but for the last one, when it is not larger than MOST.
  private restStages(most: number): void {
    const last = this.stages.pop();
    for (const stage of this.stages) stage.destroy();
    this.stages = [];
    if (last === undefined) return;
    if (last.size <= most) this.stages.push(last); else last.destroy();
  }
  // Sends the texture writes on their own, without waiting for them.
  private sendUploads(): void {
    const uploads = this.uploads;
    if (uploads === null) return;
    this.completePending();
    this.uploads = null;
    d3Hr(d3ListClose(uploads.list), "ID3D12GraphicsCommandList::Close");
    this.execute([uploads]);
  }
  private execute(frames: D3D12Frame[]): void {
    const mark = d3Mark(), lists = d3Temp(8 * frames.length);
    let count = 0;
    for (const frame of frames) { mem.writeUsize(lists, count * 8, frame.list); count++; }
    d3QueueExecute(this.handle, count, lists);
    d3Release(mark);
    this.pendingValue = this.signal();
    this.flying = frames;
  }

  // Executes one closed command list and presents the surface it rendered into; it does not wait for the GPU.
  submitOne(cb: D3D12CommandBuffer): void {
    // One fence, one pending submission: the previous one is finished before the next goes in.
    this.completePending();
    const uploads = this.uploads;
    this.uploads = null;
    if (uploads === null) this.execute([cb.frame]);
    else {
      // A write of the queue comes before what is submitted after it.
      d3Hr(d3ListClose(uploads.list), "ID3D12GraphicsCommandList::Close");
      this.execute([uploads, cb.frame]);
    }
    if (cb.surfaces.length > 0) {
      const surface = cb.surfaces[0];
      if (surface !== undefined) surface.present();
    }
  }

  submit(commandBuffers: D3D12CommandBuffer[]): void {
    for (let i = 0; i < commandBuffers.length; i++) {
      const cb = commandBuffers[i];
      if (cb === undefined) continue;
      d3Check(!cb.submitted, "a command buffer can only be submitted once");
      cb.submitted = true;
      this.submitOne(cb);
    }
  }

  writeBuffer(
    buffer: GPUBuffer,
    bufferOffset: number,
    data: ArrayBuffer | Float32Array | Uint32Array | Int32Array | Uint8Array | Uint16Array,
    dataOffset?: number,
    size?: number,
  ): void {
    const b = d3BufferOf(buffer);
    d3Check((b.usage & D3D12_BUFFER_USAGE_COPY_DST) !== 0, "buffer lacks COPY_DST usage");
    d3Check(!b.raw.readback, "writeBuffer into a MAP_READ buffer is not possible");
    this.completePending();
    const target = b.raw.contents;
    const start = dataOffset === undefined ? 0 : dataOffset;
    if (data instanceof Float32Array) {
      const count = size === undefined ? data.length - start : size;
      d3Check(bufferOffset + count * 4 <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeF32(target, bufferOffset + i * 4, data[start + i] === undefined ? 0 : data[start + i]);
    } else if (data instanceof Uint32Array) {
      const count = size === undefined ? data.length - start : size;
      d3Check(bufferOffset + count * 4 <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU32(target, bufferOffset + i * 4, data[start + i] === undefined ? 0 : data[start + i]);
    } else if (data instanceof Int32Array) {
      const count = size === undefined ? data.length - start : size;
      d3Check(bufferOffset + count * 4 <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeI32(target, bufferOffset + i * 4, data[start + i] === undefined ? 0 : data[start + i]);
    } else if (data instanceof Uint16Array) {
      const count = size === undefined ? data.length - start : size;
      d3Check(bufferOffset + count * 2 <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU16(target, bufferOffset + i * 2, data[start + i] === undefined ? 0 : data[start + i]);
    } else if (data instanceof Uint8Array) {
      const count = size === undefined ? data.length - start : size;
      d3Check(bufferOffset + count <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(target, bufferOffset + i, data[start + i] === undefined ? 0 : data[start + i]);
    } else {
      const bytes = new Uint8Array(data);
      const count = size === undefined ? bytes.length - start : size;
      d3Check(bufferOffset + count <= b.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(target, bufferOffset + i, bytes[start + i] === undefined ? 0 : bytes[start + i]);
    }
  }

  writeBufferFromPointer(buffer: GPUBuffer, bufferOffset: number, source: number, size: number): void {
    const b = d3BufferOf(buffer);
    this.completePending();
    d3Check((b.usage & D3D12_BUFFER_USAGE_COPY_DST) !== 0, "buffer lacks COPY_DST usage");
    d3Check(!b.raw.readback, "writeBuffer into a MAP_READ buffer is not possible");
    d3Check(bufferOffset + size <= b.size, "writeBuffer exceeds the buffer size");
    mem.copy(b.raw.contents + bufferOffset, source, size);
  }

  writeTexture(destination: GPUImageCopyTexture, data: ArrayBuffer | Uint8Array, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.writeTextureFromPointer(destination, mem.addr(mem.bytes(bytes)), dataLayout, size);
  }

  writeTextureFromPointer(destination: GPUImageCopyTexture, source: number, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const tex = d3TextureOf(destination.texture);
    d3Check((tex.usage & 2) !== 0, "texture lacks COPY_DST usage");
    const bpt = d3BytesPerTexel(tex.format);
    d3Check(bpt > 0, "unsupported upload format '" + tex.format + "'");
    const w = d3ExtentWidth(size);
    const h = d3ExtentHeight(size);
    const d = d3ExtentDepth(size);
    const rowBytes = w * bpt;
    const pitch = d3RoundUp(rowBytes, D3D12_ROW_PITCH_ALIGNMENT);
    const srcRow = dataLayout.bytesPerRow;
    const srcOffset = dataLayout.offset === undefined ? 0 : dataLayout.offset;
    const rows = dataLayout.rowsPerImage === undefined ? h : dataLayout.rowsPerImage;
    // A row-pitch-aligned staging copy in an upload heap, then one GPU copy that goes with the next submit.
    const at = this.stageRoom(pitch * h * d), stage = this.stages[this.stages.length - 1], frame = this.uploads;
    if (stage === undefined || frame === null) throw d3Error("no room for a texture write");
    // `source` may be an opaque pointer handle: arithmetic goes through its address.
    const srcAddress = mem.addr(source);
    for (let z = 0; z < d; z++) {
      for (let y = 0; y < h; y++) {
        mem.copy(stage.contents + at + (z * h + y) * pitch, srcAddress + srcOffset + z * rows * srcRow + y * srcRow, rowBytes);
      }
    }
    const origin = destination.origin === undefined ? null : destination.origin;
    const ox = origin !== null && origin.x !== undefined ? origin.x : 0;
    const oy = origin !== null && origin.y !== undefined ? origin.y : 0;
    const oz = origin !== null && origin.z !== undefined ? origin.z : 0;
    const mip = destination.mipLevel === undefined ? 0 : destination.mipLevel;
    const m = d3Mark();
    const src = d3Temp(D3D12_TEXTURE_COPY_LOCATION_SIZE);
    mem.writeUsize(src, D3D12_TEXTURE_COPY_LOCATION_RESOURCE, stage.resource);
    mem.writeU32(src, D3D12_TEXTURE_COPY_LOCATION_TYPE, D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT);
    mem.writeUsize(src, D3D12_TEXTURE_COPY_LOCATION_FOOTPRINT, at);
    mem.writeU32(src, D3D12_TEXTURE_COPY_FOOTPRINT_FORMAT, tex.dxgiFormat);
    mem.writeU32(src, D3D12_TEXTURE_COPY_FOOTPRINT_WIDTH, w);
    mem.writeU32(src, D3D12_TEXTURE_COPY_FOOTPRINT_HEIGHT, h);
    mem.writeU32(src, D3D12_TEXTURE_COPY_FOOTPRINT_DEPTH, d);
    mem.writeU32(src, D3D12_TEXTURE_COPY_FOOTPRINT_ROW_PITCH, pitch);
    const dst = d3Temp(D3D12_TEXTURE_COPY_LOCATION_SIZE);
    mem.writeUsize(dst, D3D12_TEXTURE_COPY_LOCATION_RESOURCE, tex.resource);
    mem.writeU32(dst, D3D12_TEXTURE_COPY_LOCATION_TYPE, D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX);
    mem.writeU32(dst, D3D12_TEXTURE_COPY_LOCATION_SUBRESOURCE, tex.dimension === "3d" ? mip : tex.subresource(mip, oz));
    tex.useState(frame.list, D3D12_RESOURCE_STATE_COPY_DEST);
    d3ListCopyTexture(frame.list, dst, ox, oy, tex.dimension === "3d" ? oz : 0, src, 0);
    d3Release(m);
  }
  // Nothing is left on the GPU, and what the queue kept for the texture writes goes.
  close(): void {
    this.settle();
    this.restStages(0);
  }

  onSubmittedWorkDone(): Promise<void> {
    this.settle();
    return Promise.resolve();
  }
}

// ---- device ----------------------------------------------------------------------------------------------------------------------

interface D3CachedBytecode {
  source: string;
  bytecode: D3Bytecode;
}

interface D3ReadyBytecode { ready: ReadyStage; bytecode: D3Bytecode }

export class D3D12Device {
  static shared: D3D12Device | null = null;
  label: string;
  handle: number;
  queue: D3D12Queue;
  name: string;
  software: boolean;
  factory: number;
  destroyed: boolean;
  resourceIncrement: number;
  samplerIncrement: number;
  rtvIncrement: number;
  rtvHeap: number;
  rtvCpuStart: number;
  rtvNext: number;
  freeFrames: D3D12Frame[];
  allFrames: D3D12Frame[];
  // COM objects whose lifetime is the device's (pipelines, root signatures).
  owned: number[];
  bytecodeKeys: string[];
  bytecodes: D3CachedBytecode[];
  readyBytecodes: D3ReadyBytecode[];
  pipelines: D3D12PipelineLibrary;

  constructor(handle: number, factory: number, name: string, software: boolean) {
    this.label = "";
    this.handle = handle;
    this.factory = factory;
    this.name = name;
    this.software = software;
    this.destroyed = false;
    this.rtvNext = 0;
    this.freeFrames = [];
    this.allFrames = [];
    this.owned = [];
    this.bytecodeKeys = [];
    this.bytecodes = [];
    this.readyBytecodes = [];
    this.pipelines = new D3D12PipelineLibrary(handle);
    D3D12Device.shared = this;
    const mark = d3Mark();
    const out = d3Temp(8);
    const qdesc = d3Temp(D3D12_COMMAND_QUEUE_DESC_SIZE);
    d3Hr(d3DeviceCreateCommandQueue(handle, qdesc, d3TempGuid(IID_ID3D12_COMMAND_QUEUE), out), "CreateCommandQueue");
    const queueHandle = d3ReadHandle(out);
    d3Hr(d3DeviceCreateFence(handle, 0, 0, d3TempGuid(IID_ID3D12_FENCE), out), "CreateFence");
    const fence = d3ReadHandle(out);
    this.queue = new D3D12Queue(this, queueHandle, fence, d3NewEvent());
    this.resourceIncrement = d3DeviceDescriptorIncrement(handle, D3D12_DESCRIPTOR_HEAP_CBV_SRV_UAV);
    this.samplerIncrement = d3DeviceDescriptorIncrement(handle, D3D12_DESCRIPTOR_HEAP_SAMPLER);
    this.rtvIncrement = d3DeviceDescriptorIncrement(handle, D3D12_DESCRIPTOR_HEAP_RTV);
    d3Trace("descriptor increments resource=" + this.resourceIncrement + " sampler=" + this.samplerIncrement + " rtv=" + this.rtvIncrement);
    this.rtvHeap = d3CreateHeap(this, D3D12_DESCRIPTOR_HEAP_RTV, D3D12_RTV_SLOTS, false);
    this.rtvCpuStart = d3HeapCpuHandle(this.rtvHeap);
    d3Release(mark);
  }

  // The next render target descriptor slot (a ring: RTVs are read when recorded, so reuse is safe).
  nextRtvHandle(): number {
    const handle = this.rtvCpuStart + (this.rtvNext % D3D12_RTV_SLOTS) * this.rtvIncrement;
    this.rtvNext++;
    return handle;
  }

  // A recording-ready frame: recycled from the pool or new.
  takeFrame(): D3D12Frame {
    const free = this.freeFrames.pop();
    if (free !== undefined) {
      free.recycle();
      return free;
    }
    const frame = new D3D12Frame(this);
    this.allFrames.push(frame);
    return frame;
  }

  giveFrame(frame: D3D12Frame): void {
    this.freeFrames.push(frame);
  }

  readyBytecode(ready: ReadyStage): D3Bytecode {
    for (const made of this.readyBytecodes) if (made.ready === ready) return made.bytecode;
    const size = readyBytes(ready.words), pointer = win32PagesAlloc(size);
    if (pointer === 0) throw d3Error("out of memory for the shader '" + ready.info.name + "'");
    writeReadyWords(ready.words, pointer);
    const bytecode: D3Bytecode = { blob: 0, pointer, size, info: ready.info };
    this.readyBytecodes.push({ ready, bytecode });
    return bytecode;
  }
  bytecodeFor(key: string, source: string): D3Bytecode | null {
    const index = this.bytecodeKeys.indexOf(key);
    if (index < 0) return null;
    const cached = this.bytecodes[index];
    if (cached === undefined || cached.source !== source) return null;
    return cached.bytecode;
  }

  rememberBytecode(key: string, source: string, bytecode: D3Bytecode): void {
    const index = this.bytecodeKeys.indexOf(key);
    const entry: D3CachedBytecode = { source, bytecode };
    if (index >= 0) {
      this.bytecodes[index] = entry;
    } else {
      this.bytecodeKeys.push(key);
      this.bytecodes.push(entry);
    }
  }

  // ---- API ----

  createBuffer(descriptor: GPUBufferDescriptor): D3D12Buffer {
    return new D3D12Buffer(this, descriptor);
  }

  createTexture(descriptor: GPUTextureDescriptor): D3D12Texture {
    return new D3D12Texture(this, descriptor, 0);
  }

  createSampler(descriptor?: GPUSamplerDescriptor): D3D12Sampler {
    return new D3D12Sampler(descriptor);
  }

  createShaderModule(descriptor: GPUShaderModuleDescriptor): D3D12ShaderModule {
    return new D3D12ShaderModule(descriptor);
  }

  createBindGroupLayout(descriptor: GPUBindGroupLayoutDescriptor): D3D12BindGroupLayout {
    return new D3D12BindGroupLayout(this, descriptor);
  }

  createPipelineLayout(descriptor: GPUPipelineLayoutDescriptor): D3D12PipelineLayout {
    const layouts: D3D12BindGroupLayout[] = [];
    for (let i = 0; i < descriptor.bindGroupLayouts.length; i++) {
      const layout = descriptor.bindGroupLayouts[i];
      if (layout !== undefined) layouts.push(d3BindGroupLayoutOf(layout));
    }
    return new D3D12PipelineLayout(this, layouts, descriptor.label === undefined ? "" : descriptor.label);
  }

  createBindGroup(descriptor: GPUBindGroupDescriptor): D3D12BindGroup {
    return new D3D12BindGroup(descriptor);
  }

  createRenderPipeline(descriptor: GPURenderPipelineDescriptor): D3D12RenderPipeline {
    return new D3D12RenderPipeline(this, descriptor);
  }

  createCommandEncoder(descriptor?: GPUObjectDescriptorBase): D3D12CommandEncoder {
    return new D3D12CommandEncoder(this, descriptor);
  }

  // A presentation surface over an HWND (a flip-model DXGI swap chain).
  createSurface(nativeWindow: number): D3D12Surface {
    return new D3D12Surface(this, nativeWindow);
  }

  // Waits for the GPU and releases everything the device owns, in dependency order. Idempotent.
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.queue.close();
    this.queue.waitFor(this.queue.signal());
    for (let i = 0; i < this.allFrames.length; i++) {
      const frame = this.allFrames[i];
      if (frame !== undefined) frame.destroy();
    }
    this.allFrames = [];
    this.freeFrames = [];
    for (let i = 0; i < this.bytecodes.length; i++) {
      const cached = this.bytecodes[i];
      if (cached !== undefined) d3ComRelease(cached.bytecode.blob);
    }
    this.bytecodes = [];
    this.bytecodeKeys = [];
    for (const made of this.readyBytecodes) win32PagesFree(made.bytecode.pointer);
    this.readyBytecodes = [];
    for (let i = 0; i < this.owned.length; i++) {
      const object = this.owned[i];
      if (object !== undefined) d3ComRelease(object);
    }
    this.owned = [];
    this.pipelines.close();
    d3ComRelease(this.rtvHeap);
    d3CloseEvent(this.queue.event);
    d3ComRelease(this.queue.fence);
    d3ComRelease(this.queue.handle);
    d3ComRelease(this.handle);
    this.handle = 0;
    if (this.factory !== 0) dxgiRelease(this.factory);
    this.factory = 0;
    if (D3D12Device.shared === this) D3D12Device.shared = null;
  }
}

// ---- surface -------------------------------------------------------------------------------------------------------------------------

// A flip-model swap chain over an HWND. `getCurrentTexture()` returns the back buffer to draw into; submitting a command
// buffer that rendered into it presents it (vsync).
export class D3D12Surface {
  device: D3D12Device;
  window: number;
  swapChain: number;
  format: GPUTextureFormat;
  width: number;
  height: number;
  usage: number;
  configured: boolean;
  actualWidth: number;
  actualHeight: number;
  textures: D3D12Texture[];
  alphaMode: GPUCanvasAlphaMode = "opaque";
  // Of a surface that is not opaque: the device of DirectComposition, and the visual of the window.
  composition = 0;
  target = 0;
  visual = 0;
  /** Runs when the picture is drawn and about to be shown, for what has to reach the screen with it. The picture then waits for no other. */
  beforePresent: (() => void) | undefined = undefined;
  // The monitor the window was on, and its output.
  monitor = 0;
  output = 0;

  constructor(device: D3D12Device, window: number) {
    this.device = device;
    this.window = window;
    this.swapChain = 0;
    this.format = "bgra8unorm";
    this.width = 0;
    this.height = 0;
    this.usage = 16;
    this.configured = false;
    this.actualWidth = 0;
    this.actualHeight = 0;
    this.textures = [];
  }

  configure(format: GPUTextureFormat, width: number, height: number, usage: number, alphaMode: GPUCanvasAlphaMode = "opaque"): void {
    d3Check(format === "bgra8unorm" || format === "rgba8unorm", "a swap chain on the Direct3D 12 backend supports bgra8unorm and rgba8unorm");
    d3Check(width > 0 && height > 0, "surface dimensions must be greater than 0");
    if (this.configured && this.format === format && this.width === width && this.height === height && this.alphaMode === alphaMode) return;
    this.device.queue.completePending();
    this.device.queue.waitFor(this.device.queue.signal());
    this.releaseBuffers();
    if (this.swapChain !== 0 && this.format === format && this.alphaMode === alphaMode) {
      d3Hr(d3SwapChainResizeBuffers(this.swapChain, 2, width, height, d3TextureFormat(format), 0), "IDXGISwapChain::ResizeBuffers");
    } else {
      this.destroySwapChain();
      this.alphaMode = alphaMode;
      this.createSwapChain(format, width, height);
    }
    this.format = format;
    this.width = width;
    this.height = height;
    this.usage = usage;
    this.configured = true;
    this.actualWidth = width;
    this.actualHeight = height;
    this.fetchBuffers();
  }

  createSwapChain(format: GPUTextureFormat, width: number, height: number): void {
    const mark = d3Mark();
    const out = d3Temp(8);
    d3Hr(d3ComQueryInterface(this.device.factory, d3TempGuid(IID_IDXGI_FACTORY2), out), "QueryInterface(IDXGIFactory2)");
    const factory2 = d3ReadHandle(out);
    const desc = d3Temp(DXGI_SWAP_CHAIN_DESC1_SIZE), through = this.alphaMode === "premultiplied";
    mem.writeU32(desc, DXGI_SWAP_CHAIN_WIDTH, width);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_HEIGHT, height);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_FORMAT, d3TextureFormat(format));
    mem.writeU32(desc, DXGI_SWAP_CHAIN_SAMPLE_COUNT, 1);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_USAGE, DXGI_USAGE_RENDER_TARGET_OUTPUT);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_BUFFERS, 2);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_SCALING, through ? DXGI_SCALING_STRETCH : DXGI_SCALING_NONE);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_EFFECT, DXGI_SWAP_EFFECT_FLIP_DISCARD);
    mem.writeU32(desc, DXGI_SWAP_CHAIN_ALPHA, through ? DXGI_ALPHA_MODE_PREMULTIPLIED : DXGI_ALPHA_MODE_IGNORE);
    const created = through
      ? d3FactoryCreateSwapChainForComposition(factory2, this.device.queue.handle, desc, 0, out)
      : d3FactoryCreateSwapChainForHwnd(factory2, this.device.queue.handle, this.window, desc, 0, 0, out);
    d3ComRelease(factory2);
    d3Hr(created, through ? "IDXGIFactory2::CreateSwapChainForComposition" : "IDXGIFactory2::CreateSwapChainForHwnd");
    const chain1 = d3ReadHandle(out);
    const upgraded = d3ComQueryInterface(chain1, d3TempGuid(IID_IDXGI_SWAP_CHAIN3), out);
    d3ComRelease(chain1);
    d3Hr(upgraded, "QueryInterface(IDXGISwapChain3)");
    this.swapChain = d3ReadHandle(out);
    if (through) this.compose();
    d3Release(mark);
  }

  // Shows the swap chain over the window and over the windows inside of it.
  compose(): void {
    const mark = d3Mark();
    const out = d3Temp(8);
    if (this.composition === 0) {
      d3Hr(d3CompositionCreateDevice(0, d3TempGuid(IID_IDCOMPOSITION_DEVICE), out), "DCompositionCreateDevice");
      this.composition = d3ReadHandle(out);
      d3Hr(d3CompositionTargetForWindow(this.composition, this.window, 1, out), "IDCompositionDevice::CreateTargetForHwnd");
      this.target = d3ReadHandle(out);
      d3Hr(d3CompositionCreateVisual(this.composition, out), "IDCompositionDevice::CreateVisual");
      this.visual = d3ReadHandle(out);
      d3Hr(d3CompositionSetRoot(this.target, this.visual), "IDCompositionTarget::SetRoot");
    }
    d3Hr(d3CompositionSetContent(this.visual, this.swapChain), "IDCompositionVisual::SetContent");
    d3Hr(d3CompositionCommit(this.composition), "IDCompositionDevice::Commit");
    d3Release(mark);
  }

  fetchBuffers(): void {
    const mark = d3Mark();
    const out = d3Temp(8);
    this.textures = [];
    for (let i = 0; i < 2; i++) {
      d3Hr(d3SwapChainGetBuffer(this.swapChain, i, d3TempGuid(IID_ID3D12_RESOURCE), out), "IDXGISwapChain::GetBuffer");
      const texture = new D3D12Texture(this.device, { size: { width: this.width, height: this.height }, format: this.format, usage: this.usage | 16 | 1 }, d3ReadHandle(out));
      texture.surface = this;
      this.textures.push(texture);
    }
    d3Release(mark);
  }

  releaseBuffers(): void {
    for (let i = 0; i < this.textures.length; i++) {
      const texture = this.textures[i];
      if (texture !== undefined) d3ComRelease(texture.resource);
    }
    this.textures = [];
  }

  destroySwapChain(): void {
    if (this.swapChain !== 0) d3ComRelease(this.swapChain);
    this.swapChain = 0;
  }

  /** Its window is gone. What the GPU still draws in it ends first. */
  destroy(): void {
    if (this.configured) {
      this.device.queue.completePending();
      this.device.queue.waitFor(this.device.queue.signal());
    }
    this.configured = false;
    this.releaseBuffers();
    this.destroySwapChain();
    for (const held of [this.visual, this.target, this.composition, this.output]) if (held !== 0) d3ComRelease(held);
    this.visual = 0;
    this.target = 0;
    this.composition = 0;
    this.output = 0;
    this.monitor = 0;
  }

  getCurrentTexture(): D3D12Texture {
    d3Check(this.configured, "the surface is not configured");
    // The GPU may still be drawing into the buffer about to be handed out.
    this.device.queue.completePending();
    const index = d3SwapChainCurrentBackBuffer(this.swapChain);
    const texture = this.textures[index];
    if (texture === undefined) throw d3Error("the swap chain has no back buffer " + index);
    return texture;
  }

  // Called by the queue right after the command list that drew into the back buffer was executed.
  present(): void {
    const before = this.beforePresent;
    let interval = 1;
    if (before !== undefined) {
      // The window changes at once and a picture when the GPU is done with it: both go in at the start of a picture of the monitor.
      this.device.queue.completePending();
      if (this.waitForMonitor()) interval = 0;
      before();
    }
    d3Hr(d3SwapChainPresent(this.swapChain, interval, 0), "IDXGISwapChain::Present");
  }

  // Until the monitor starts its next picture. False when there is no monitor to wait for.
  waitForMonitor(): boolean {
    const monitor = mem.addr(d3MonitorOfWindow(this.window, 2));
    if (monitor !== this.monitor) {
      if (this.output !== 0) d3ComRelease(this.output);
      this.monitor = monitor;
      this.output = this.outputOf(monitor);
    }
    return this.output !== 0 && d3OutputWaitForVBlank(this.output) >= 0;
  }
  outputOf(monitor: number): number {
    const mark = d3Mark(), out = d3Temp(8), desc = d3Temp(DXGI_OUTPUT_DESC_SIZE);
    let found = 0;
    for (let i = 0; found === 0 && dxgiEnumAdapters1(this.device.factory, i, out) >= 0; i++) {
      const adapter = d3ReadHandle(out);
      for (let k = 0; found === 0 && d3AdapterEnumOutputs(adapter, k, out) >= 0; k++) {
        const output = d3ReadHandle(out);
        if (d3OutputDescription(output, desc) >= 0 && mem.readUsize(desc, DXGI_OUTPUT_DESC_MONITOR) === monitor) found = output;
        else d3ComRelease(output);
      }
      d3ComRelease(adapter);
    }
    d3Release(mark);
    return found;
  }
}

// ---- adapter and device creation -------------------------------------------------------------------------------------------------------

export class D3D12Adapter {
  name: string;
  software: boolean;

  constructor(name: string, software: boolean) {
    this.name = name;
    this.software = software;
  }

  async requestDevice(): Promise<D3D12Device> {
    const device = createD3d12DeviceSync();
    if (device === null) throw d3Error("no Direct3D 12 device is available");
    return device;
  }
}

function d3AdapterName(desc: number): string {
  let name = "";
  for (let i = 0; i < DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS; i++) {
    const code = mem.readU16(desc, DXGI_ADAPTER_DESC1_DESCRIPTION + i * 2);
    if (code === 0) break;
    name += code < 128 ? String.fromCharCode(code) : "?";
  }
  return name;
}

function d3Lower(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += String.fromCharCode(code >= 65 && code <= 90 ? code + 32 : code);
  }
  return out;
}

// Creates the DXGI factory, picks an adapter and creates the device. Preference: hardware in the order of the system, whose first is the one
// with the desktop on it (a discrete GPU with no screen of its own costs a copy of each frame, and its driver some 85 MB of the process), then
// WARP (the software adapter) when no hardware adapter can create a device. `NTWG_D3D12_ADAPTER` (an index or a part of the adapter name, e.g. `nvidia`, `intel`,
// `basic`) forces one; `NTWG_D3D12_DEBUG=1` turns the debug layer on when the system has it. Null without a device.
export function createD3d12DeviceSync(): D3D12Device | null {
  const shared = D3D12Device.shared;
  if (shared !== null) return shared;
  const mark = d3Mark();
  if (d3Environment("NTWG_D3D12_DEBUG") === "1") {
    const debugSlot = d3Temp(8);
    if (d3GetDebugInterface(d3TempGuid(IID_ID3D12_DEBUG), debugSlot) >= 0) {
      const debug = d3ReadHandle(debugSlot);
      d3DebugEnable(debug);
      d3ComRelease(debug);
    }
  }
  const factory = dxgiCreateFactory();
  if (factory === 0) {
    d3Release(mark);
    return null;
  }
  const out = d3Temp(8);
  const desc = d3Temp(DXGI_ADAPTER_DESC1_SIZE);
  const names: string[] = [];
  const software: boolean[] = [];
  const adapters: number[] = [];
  for (let i = 0; i < 32; i++) {
    const status = dxgiEnumAdapters1(factory, i, out);
    if (status === DXGI_ERROR_NOT_FOUND || status < 0) break;
    const adapter = d3ReadHandle(out);
    dxgiAdapterGetDesc1Into(adapter, desc);
    names.push(d3AdapterName(desc));
    software.push((mem.readU32(desc, DXGI_ADAPTER_DESC1_FLAGS) & DXGI_ADAPTER_FLAG_SOFTWARE) !== 0);
    adapters.push(adapter);
  }
  // Candidates in preference order: the forced one only, or hardware then software.
  const order: number[] = [];
  const forced = d3Lower(d3Environment("NTWG_D3D12_ADAPTER"));
  if (forced !== "") {
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (name !== undefined && (d3Lower(name).indexOf(forced) >= 0 || String(i) === forced)) order.push(i);
    }
  } else {
    for (let i = 0; i < names.length; i++) if (software[i] !== true) order.push(i);
    for (let i = 0; i < names.length; i++) if (software[i] === true) order.push(i);
  }
  let device: D3D12Device | null = null;
  for (let k = 0; k < order.length && device === null; k++) {
    const index = order[k];
    if (index === undefined) continue;
    const adapter = adapters[index];
    if (adapter === undefined) continue;
    const created = d3CreateDevice(adapter, D3D_FEATURE_LEVEL_11_0, d3TempGuid(IID_ID3D12_DEVICE), out);
    if (created < 0) continue;
    const name = names[index];
    device = new D3D12Device(d3ReadHandle(out), factory, name === undefined ? "" : name, software[index] === true);
  }
  for (let i = 0; i < adapters.length; i++) {
    const adapter = adapters[i];
    if (adapter !== undefined) dxgiRelease(adapter);
  }
  if (device === null) dxgiRelease(factory);
  d3Release(mark);
  return device;
}

export async function requestD3d12Adapter(): Promise<D3D12Adapter | null> {
  const device = createD3d12DeviceSync();
  if (device === null) return null;
  return new D3D12Adapter(device.name, device.software);
}
