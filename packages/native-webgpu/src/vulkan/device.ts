// WebGPU on Vulkan, written in TS and compiled by ntsc. The WGSL translator (src/wgsl)
// produces SPIR-V; Vulkan calls go through native:ffi.
//
// Same simplifications as the Metal backend (see WEBGPU_BACKEND.md):
//  - validation failures throw an Error synchronously (no error scopes yet);
//  - one submission in flight, retired before the next submit or shared writes.
// Vulkan specifics:
//  - classic render passes (core Vulkan 1.0), created and cached per attachment set;
//  - image layouts are tracked per texture at record time; every operation moves a texture
//    from its resting layout to the layout it needs and back, so a bind group can always
//    assume SHADER_READ_ONLY for sampled textures;
//  - viewports use a negative height so WebGPU's y-up clip space and top-left framebuffer
//    origin come out as the API defines them;
//  - all buffers live in host-visible, host-coherent memory (mobile GPUs share memory).
import { useConfiguredExtent } from "./surface-extent.ts";
import { VulkanPipelineCache } from "./pipeline-cache.ts";
import { readyBytes, readyStagesOf, writeReadyWords } from "../ready-shader.ts";
import type { ReadyStage } from "../ready-shader.ts";
import { VulkanAcquireSlots } from "./acquire-slot.ts";
import { VulkanCompletedCommandSlot } from "./command-buffer-slot.ts";
import { VulkanImageFramebuffer } from "./framebuffer-cache.ts";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import {
  VK_ERROR_OUT_OF_DATE_KHR,
  VK_LAYOUT_COLOR_ATTACHMENT,
  VK_LAYOUT_GENERAL,
  VK_LAYOUT_PRESENT_SRC,
  VK_LAYOUT_SHADER_READ_ONLY,
  VK_LAYOUT_TRANSFER_DST,
  VK_LAYOUT_TRANSFER_SRC,
  VK_LAYOUT_UNDEFINED,
  VK_STYPE_ANDROID_SURFACE_CREATE_INFO_KHR,
  VK_STYPE_APPLICATION_INFO,
  VK_STYPE_BUFFER_CREATE_INFO,
  VK_STYPE_COMMAND_BUFFER_ALLOCATE_INFO,
  VK_STYPE_COMMAND_BUFFER_BEGIN_INFO,
  VK_STYPE_COMMAND_POOL_CREATE_INFO,
  VK_STYPE_DESCRIPTOR_POOL_CREATE_INFO,
  VK_STYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
  VK_STYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
  VK_STYPE_DEVICE_CREATE_INFO,
  VK_STYPE_DEVICE_QUEUE_CREATE_INFO,
  VK_STYPE_FENCE_CREATE_INFO,
  VK_STYPE_FRAMEBUFFER_CREATE_INFO,
  VK_STYPE_GRAPHICS_PIPELINE_CREATE_INFO,
  VK_STYPE_IMAGE_CREATE_INFO,
  VK_STYPE_IMAGE_MEMORY_BARRIER,
  VK_STYPE_IMAGE_VIEW_CREATE_INFO,
  VK_STYPE_INSTANCE_CREATE_INFO,
  VK_STYPE_MEMORY_ALLOCATE_INFO,
  VK_STYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_LAYOUT_CREATE_INFO,
  VK_STYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
  VK_STYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO,
  VK_STYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO,
  VK_STYPE_PRESENT_INFO_KHR,
  VK_STYPE_RENDER_PASS_BEGIN_INFO,
  VK_STYPE_RENDER_PASS_CREATE_INFO,
  VK_STYPE_SAMPLER_CREATE_INFO,
  VK_STYPE_SEMAPHORE_CREATE_INFO,
  VK_STYPE_SHADER_MODULE_CREATE_INFO,
  VK_STYPE_SUBMIT_INFO,
  VK_STYPE_SWAPCHAIN_CREATE_INFO_KHR,
  VK_STYPE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT,
  VK_SWAPCHAIN_CREATE_DEFERRED_MEMORY_ALLOCATION,
  VK_STYPE_WRITE_DESCRIPTOR_SET,
  vkAcquireNextImageKHR,
  vkAddressMode,
  vkAllocateCommandBuffers,
  vkAllocateDescriptorSets,
  vkAllocateMemory,
  vkBeginCommandBuffer,
  vkBindBufferMemory,
  vkBindImageMemory,
  vkBlendFactor,
  vkBlendOperation,
  vkBufferUsage,
  vkBytesPerTexel,
  vkCmdBeginRenderPass,
  vkCmdBindDescriptorSets,
  vkCmdBindIndexBuffer,
  vkCmdBindPipeline,
  vkCmdBindVertexBuffers,
  vkCmdClearColorImage,
  vkCmdCopyBuffer,
  vkCmdCopyBufferToImage,
  vkCmdCopyImageToBuffer,
  vkCmdDraw,
  vkCmdDrawIndexed,
  vkCmdEndRenderPass,
  vkCmdPipelineBarrier,
  vkCmdSetBlendConstants,
  vkCmdSetScissor,
  vkCmdSetViewport,
  vkCompareOp,
  vkCreateAndroidSurfaceKHR,
  vkCreateBuffer,
  vkCreateCommandPool,
  vkCreateDescriptorPool,
  vkCreateDescriptorSetLayout,
  vkCreateDevice,
  vkCreateFence,
  vkCreateFramebuffer,
  readHandle,
  vkCreateGraphicsPipelines,
  vkCreateImage,
  vkCreateImageView,
  vkCreateInstance,
  vkCreatePipelineLayout,
  vkCreateRenderPass,
  vkCreateSampler,
  vkCreateSemaphore,
  vkCreateShaderModule,
  vkCreateSwapchainKHR,
  vkDestroyBuffer,
  vkDestroyFramebuffer,
  vkDestroyImage,
  vkDestroyImageView,
  vkDestroySemaphore,
  vkDestroyShaderModule,
  vkDestroySurfaceKHR,
  vkDestroySwapchainKHR,
  vkDeviceWaitIdle,
  vkEndCommandBuffer,
  vkEnumerateDeviceExtensionProperties,
  vkEnumerateInstanceExtensionProperties,
  vkEnumeratePhysicalDevices,
  vkFormat,
  vkFreeCommandBuffers,
  vkFreeMemory,
  vkGetBufferMemoryRequirements,
  vkGetDeviceQueue,
  vkGetImageMemoryRequirements,
  vkGetPhysicalDeviceMemoryProperties,
  vkGetPhysicalDeviceProperties,
  vkGetPhysicalDeviceQueueFamilyProperties,
  vkGetPhysicalDeviceSurfaceCapabilitiesKHR,
  vkGetPhysicalDeviceSurfaceFormatsKHR,
  vkGetPhysicalDeviceSurfaceSupportKHR,
  vkGetSwapchainImagesKHR,
  vkImageUsage,
  vkIsDepthFormat,
  vkMapMemory,
  vkMark,
  vkQueuePresentKHR,
  vkQueueSubmit,
  vkReadString,
  vkRelease,
  vkResetFences,
  vkTemp,
  vkTempString,
  vkTopology,
  vkUpdateDescriptorSets,
  vkVertexFormat,
  vkWaitForFences,
  vkNowMicros,
} from "./vk.ts";
import { analyzeWgsl, formatDiagnostic } from "../wgsl/index.ts";
import type { CheckedModule } from "../wgsl/index.ts";
import { writeSpirv } from "../wgsl/spirv.ts";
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

const MAX_BIND_GROUPS = 4;
const MAX_VERTEX_BUFFERS = 8;
const STAGE_VERTEX = 1;
const STAGE_FRAGMENT = 2;
const TIMEOUT_NS = 30000000000;
// Where texels wait for the GPU: the first buffer, the largest one that is kept, and how much goes at most before it is sent on its own.
const STAGE_FIRST = 1 << 16, STAGE_KEPT = 1 << 21, STAGED_MOST = 1 << 25;

const ALL_COMMANDS = 0x10000;
const MEMORY_RW = 0x18000;

function gpuError(message: string): Error {
  return new Error("WebGPU/Vulkan: " + message);
}

function check(ok: boolean, message: string): void {
  if (!ok) throw gpuError(message);
}

function vkCheck(result: number, what: string): void {
  if (result !== 0) throw gpuError(what + " failed (VkResult " + result + ")");
}

// Narrowing helpers (ntsc Strong has no casts through unknown: `instanceof` narrows).
function bufferOf(x: GPUBuffer): VulkanBuffer {
  if (x instanceof VulkanBuffer) return x;
  throw gpuError("expected a buffer created by this device");
}
function textureOf(x: GPUTexture): VulkanTexture {
  if (x instanceof VulkanTexture) return x;
  throw gpuError("expected a texture created by this device");
}
function textureViewOf(x: GPUBindingResource): VulkanTextureView {
  if (x instanceof VulkanTextureView) return x;
  throw gpuError("expected a texture view created by this device");
}
function samplerOf(x: GPUBindingResource): VulkanSampler {
  if (x instanceof VulkanSampler) return x;
  throw gpuError("expected a sampler created by this device");
}
function shaderModuleOf(x: GPUShaderModule): VulkanShaderModule {
  if (x instanceof VulkanShaderModule) return x;
  throw gpuError("expected a shader module created by this device");
}
function bindGroupLayoutOf(x: GPUBindGroupLayout): VulkanBindGroupLayout {
  if (x instanceof VulkanBindGroupLayout) return x;
  throw gpuError("expected a bind group layout created by this device");
}
function pipelineLayoutOf(x: GPUPipelineLayout): VulkanPipelineLayout {
  if (x instanceof VulkanPipelineLayout) return x;
  throw gpuError("expected a pipeline layout created by this device");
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

// ---- barriers ----------------------------------------------------------------------------------------

// All subresources of `image` from `oldLayout` to `newLayout`, ordered against all earlier and
// later work. Coarse on purpose: the UI issues a handful per frame.
function recordImageBarrier(cb: number, image: number, aspect: number, mips: number, layers: number, oldLayout: number, newLayout: number): void {
  const mark = vkMark();
  const b = vkTemp(72);
  mem.writeU32(b, 0, VK_STYPE_IMAGE_MEMORY_BARRIER);
  mem.writeU32(b, 16, MEMORY_RW);
  mem.writeU32(b, 20, MEMORY_RW);
  mem.writeU32(b, 24, oldLayout);
  mem.writeU32(b, 28, newLayout);
  mem.writeU32(b, 32, 0xffffffff);
  mem.writeU32(b, 36, 0xffffffff);
  mem.writeUsize(b, 40, image);
  mem.writeU32(b, 48, aspect);
  mem.writeU32(b, 52, 0);
  mem.writeU32(b, 56, mips);
  mem.writeU32(b, 60, 0);
  mem.writeU32(b, 64, layers);
  vkCmdPipelineBarrier(cb, ALL_COMMANDS, ALL_COMMANDS, 0, 0, 0, 0, 0, 1, b);
  vkRelease(mark);
}

// ---- buffer --------------------------------------------------------------------------------------------

// A VkBuffer bound to its own host-visible allocation, mapped for its whole life.
export class VulkanRawBuffer {
  handle: number;
  memory: number;
  contents: number;
  size: number;

  constructor(device: VulkanDevice, size: number, vkUsage: number) {
    this.size = size;
    const mark = vkMark();
    const info = vkTemp(56);
    mem.writeU32(info, 0, VK_STYPE_BUFFER_CREATE_INFO);
    mem.writeUsize(info, 24, size);
    mem.writeU32(info, 32, vkUsage);
    const out = vkTemp(16);
    vkCheck(vkCreateBuffer(device.handle, info, 0, out), "vkCreateBuffer");
    this.handle = readHandle(out);
    const req = vkTemp(32);
    vkGetBufferMemoryRequirements(device.handle, this.handle, req);
    const allocSize = mem.readUsize(req, 0);
    const typeBits = mem.readU32(req, 16);
    const type = device.findMemoryType(typeBits, 6);
    check(type >= 0, "no host-visible memory type for a " + size + "-byte buffer");
    const alloc = vkTemp(32);
    mem.writeU32(alloc, 0, VK_STYPE_MEMORY_ALLOCATE_INFO);
    mem.writeUsize(alloc, 16, allocSize);
    mem.writeU32(alloc, 24, type);
    vkCheck(vkAllocateMemory(device.handle, alloc, 0, out), "vkAllocateMemory (buffer)");
    this.memory = readHandle(out);
    vkCheck(vkBindBufferMemory(device.handle, this.handle, this.memory, 0), "vkBindBufferMemory");
    vkCheck(vkMapMemory(device.handle, this.memory, 0, size, 0, out), "vkMapMemory");
    this.contents = readHandle(out);
    mem.fill(this.contents, 0, size);
    vkRelease(mark);
  }

  destroy(device: VulkanDevice): void {
    vkDestroyBuffer(device.handle, this.handle, 0);
    vkFreeMemory(device.handle, this.memory, 0);
  }
}

export class VulkanBuffer {
  label: string;
  size: number;
  usage: number;
  raw: VulkanRawBuffer;
  handle: number;
  contents: number;
  device: VulkanDevice;
  destroyed: boolean;
  // 0 unmapped, 1 mapped for reading, 2 mapped for writing
  mapState: number;
  mappedOffset: number;
  mappedCopy: ArrayBuffer | null;

  constructor(device: VulkanDevice, descriptor: GPUBufferDescriptor) {
    check(descriptor.size > 0, "buffer size must be greater than 0");
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.size = descriptor.size;
    this.usage = descriptor.usage;
    this.device = device;
    this.destroyed = false;
    this.mapState = 0;
    this.mappedOffset = 0;
    this.mappedCopy = null;
    // Round up to a multiple of 4: copy commands work in 4-byte units.
    const length = Math.ceil(descriptor.size / 4) * 4;
    this.raw = new VulkanRawBuffer(device, length, vkBufferUsage(descriptor.usage));
    this.handle = this.raw.handle;
    this.contents = this.raw.contents;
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
    // The GPU may still be writing what is about to be read.
    this.device.queue.completePending();
    this.mapState = mode === 1 ? 1 : 2;
    this.mappedOffset = offset === undefined ? 0 : offset;
    const length = size === undefined ? this.size - this.mappedOffset : size;
    this.mappedCopy = new ArrayBuffer(length);
    if (mode === 1) {
      const bytes = new Uint8Array(this.mappedCopy);
      mem.copy(mem.bytes(bytes), this.raw.contents + this.mappedOffset, length);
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
      const bytes = new Uint8Array(this.mappedCopy);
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
    this.raw.destroy(this.device);
  }
}

// ---- texture -------------------------------------------------------------------------------------------

export class VulkanTexture {
  label: string;
  width: number;
  height: number;
  depthOrArrayLayers: number;
  mipLevelCount: number;
  sampleCount: number;
  dimension: "1d" | "2d" | "3d";
  format: GPUTextureFormat;
  usage: number;
  device: VulkanDevice;
  image: number;
  memory: number;
  destroyed: boolean;
  ownsImage: boolean;
  aspect: number;
  // The layout the image is in at this point of command recording, and the one it rests in.
  layout: number;
  home: number;
  // Index in the swapchain for surface textures, -1 otherwise.
  swapchainIndex: number;
  surface: VulkanSurface | null;
  cachedView: VulkanTextureView | null;
  // The other views (`cachedView` is that of the whole image). They go with the texture: a view has no `destroy` of its own.
  views: VulkanTextureView[];
  imageFramebuffer: VulkanImageFramebuffer | null;

  constructor(device: VulkanDevice, descriptor: GPUTextureDescriptor, existingImage: number) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.device = device;
    this.width = extentWidth(descriptor.size);
    this.height = extentHeight(descriptor.size);
    this.depthOrArrayLayers = extentDepth(descriptor.size);
    this.mipLevelCount = descriptor.mipLevelCount === undefined ? 1 : descriptor.mipLevelCount;
    this.sampleCount = descriptor.sampleCount === undefined ? 1 : descriptor.sampleCount;
    this.dimension = descriptor.dimension === undefined ? "2d" : descriptor.dimension;
    this.format = descriptor.format;
    this.usage = descriptor.usage;
    this.destroyed = false;
    this.ownsImage = true;
    this.swapchainIndex = -1;
    this.surface = null;
    this.cachedView = null;
    this.views = [];
    this.imageFramebuffer = null;
    this.memory = 0;
    this.image = 0;
    const depth = vkIsDepthFormat(descriptor.format);
    this.aspect = depth ? 2 : 1;
    this.layout = VK_LAYOUT_UNDEFINED;
    this.home = (descriptor.usage & 4) !== 0 ? VK_LAYOUT_SHADER_READ_ONLY : (descriptor.usage & 16) !== 0 ? VK_LAYOUT_COLOR_ATTACHMENT : VK_LAYOUT_GENERAL;
    if (existingImage !== 0) {
      this.image = existingImage;
      this.ownsImage = false;
      return;
    }
    const fmt = vkFormat(descriptor.format);
    check(fmt !== 0, "unsupported texture format '" + descriptor.format + "'");
    check(this.width > 0 && this.height > 0 && this.depthOrArrayLayers > 0, "texture dimensions must be greater than 0");
    check(this.sampleCount === 1, "multisampled textures are not supported by the Vulkan backend yet");
    const mark = vkMark();
    const info = vkTemp(88);
    mem.writeU32(info, 0, VK_STYPE_IMAGE_CREATE_INFO);
    mem.writeU32(info, 20, this.dimension === "1d" ? 0 : this.dimension === "3d" ? 2 : 1);
    mem.writeU32(info, 24, fmt);
    mem.writeU32(info, 28, this.width);
    mem.writeU32(info, 32, this.height);
    mem.writeU32(info, 36, this.dimension === "3d" ? this.depthOrArrayLayers : 1);
    mem.writeU32(info, 40, this.mipLevelCount);
    mem.writeU32(info, 44, this.dimension === "3d" ? 1 : this.depthOrArrayLayers);
    mem.writeU32(info, 48, 1);
    mem.writeU32(info, 52, 0);
    mem.writeU32(info, 56, vkImageUsage(descriptor.usage, depth));
    mem.writeU32(info, 80, VK_LAYOUT_UNDEFINED);
    const out = vkTemp(16);
    vkCheck(vkCreateImage(device.handle, info, 0, out), "vkCreateImage");
    this.image = readHandle(out);
    const req = vkTemp(32);
    vkGetImageMemoryRequirements(device.handle, this.image, req);
    const type = device.findMemoryType(mem.readU32(req, 16), 1);
    check(type >= 0, "no device-local memory type for a texture");
    const alloc = vkTemp(32);
    mem.writeU32(alloc, 0, VK_STYPE_MEMORY_ALLOCATE_INFO);
    mem.writeUsize(alloc, 16, mem.readUsize(req, 0));
    mem.writeU32(alloc, 24, type);
    vkCheck(vkAllocateMemory(device.handle, alloc, 0, out), "vkAllocateMemory (image)");
    this.memory = readHandle(out);
    vkCheck(vkBindImageMemory(device.handle, this.image, this.memory, 0), "vkBindImageMemory");
    vkRelease(mark);
    device.zeroImage(this);
  }

  layerCount(): number {
    return this.dimension === "3d" ? 1 : this.depthOrArrayLayers;
  }

  // Moves the image to `target` in `cb` (a no-op when it is already there).
  useLayout(cb: number, target: number): void {
    if (this.layout === target) return;
    recordImageBarrier(cb, this.image, this.aspect, this.mipLevelCount, this.layerCount(), this.layout, target);
    this.layout = target;
  }

  createView(descriptor?: GPUTextureViewDescriptor): VulkanTextureView {
    check(!this.destroyed, "texture is destroyed");
    if (descriptor === undefined) {
      if (this.cachedView === null) this.cachedView = new VulkanTextureView(this, undefined);
      return this.cachedView;
    }
    const view = new VulkanTextureView(this, descriptor);
    this.views.push(view);
    return view;
  }

  // The caller has completed pending submissions.
  releaseViews(): void {
    for (let i = 0; i < this.views.length; i++) vkDestroyImageView(this.device.handle, this.views[i]!.handle, 0);
    this.views = [];
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.device.queue.settle();
    this.releaseViews();
    if (this.ownsImage) {
      const whole = this.cachedView;
      this.cachedView = null;
      if (whole !== null) vkDestroyImageView(this.device.handle, whole.handle, 0);
      vkDestroyImage(this.device.handle, this.image, 0);
      vkFreeMemory(this.device.handle, this.memory, 0);
    }
  }
}

export class VulkanTextureView {
  label: string;
  texture: VulkanTexture;
  handle: number;
  format: GPUTextureFormat;
  width: number;
  height: number;

  constructor(texture: VulkanTexture, descriptor?: GPUTextureViewDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.texture = texture;
    this.format = descriptor !== undefined && descriptor.format !== undefined ? descriptor.format : texture.format;
    const baseMip = descriptor !== undefined && descriptor.baseMipLevel !== undefined ? descriptor.baseMipLevel : 0;
    const mips = descriptor !== undefined && descriptor.mipLevelCount !== undefined ? descriptor.mipLevelCount : texture.mipLevelCount - baseMip;
    const baseLayer = descriptor !== undefined && descriptor.baseArrayLayer !== undefined ? descriptor.baseArrayLayer : 0;
    const layers = descriptor !== undefined && descriptor.arrayLayerCount !== undefined ? descriptor.arrayLayerCount : texture.layerCount() - baseLayer;
    const dim =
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
    for (let i = 0; i < baseMip; i++) {
      levelWidth = Math.max(1, Math.floor(levelWidth / 2));
      levelHeight = Math.max(1, Math.floor(levelHeight / 2));
    }
    this.width = levelWidth;
    this.height = levelHeight;
    const viewType = dim === "1d" ? 0 : dim === "2d" ? 1 : dim === "3d" ? 2 : dim === "cube" ? 3 : dim === "2d-array" ? 5 : 6;
    const mark = vkMark();
    const info = vkTemp(80);
    mem.writeU32(info, 0, VK_STYPE_IMAGE_VIEW_CREATE_INFO);
    mem.writeUsize(info, 24, texture.image);
    mem.writeU32(info, 32, viewType);
    mem.writeU32(info, 36, vkFormat(this.format));
    // components stay IDENTITY (0)
    mem.writeU32(info, 56, texture.aspect);
    mem.writeU32(info, 60, baseMip);
    mem.writeU32(info, 64, mips);
    mem.writeU32(info, 68, baseLayer);
    mem.writeU32(info, 72, dim === "3d" ? 1 : layers);
    const out = vkTemp(16);
    vkCheck(vkCreateImageView(texture.device.handle, info, 0, out), "vkCreateImageView");
    this.handle = readHandle(out);
    vkRelease(mark);
  }
}

// ---- sampler ----------------------------------------------------------------------------------------------

export class VulkanSampler {
  label: string;
  handle: number;

  constructor(device: VulkanDevice, descriptor?: GPUSamplerDescriptor) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    const mark = vkMark();
    const info = vkTemp(80);
    mem.writeU32(info, 0, VK_STYPE_SAMPLER_CREATE_INFO);
    const mag = descriptor !== undefined && descriptor.magFilter !== undefined ? descriptor.magFilter : "nearest";
    const min = descriptor !== undefined && descriptor.minFilter !== undefined ? descriptor.minFilter : "nearest";
    const mip = descriptor !== undefined && descriptor.mipmapFilter !== undefined ? descriptor.mipmapFilter : "nearest";
    mem.writeU32(info, 20, mag === "linear" ? 1 : 0);
    mem.writeU32(info, 24, min === "linear" ? 1 : 0);
    mem.writeU32(info, 28, mip === "linear" ? 1 : 0);
    mem.writeU32(info, 32, vkAddressMode(descriptor !== undefined && descriptor.addressModeU !== undefined ? descriptor.addressModeU : "clamp-to-edge"));
    mem.writeU32(info, 36, vkAddressMode(descriptor !== undefined && descriptor.addressModeV !== undefined ? descriptor.addressModeV : "clamp-to-edge"));
    mem.writeU32(info, 40, vkAddressMode(descriptor !== undefined && descriptor.addressModeW !== undefined ? descriptor.addressModeW : "clamp-to-edge"));
    mem.writeF32(info, 44, 0);
    mem.writeU32(info, 48, 0);
    mem.writeF32(info, 52, 1);
    if (descriptor !== undefined && descriptor.compare !== undefined) {
      mem.writeU32(info, 56, 1);
      mem.writeU32(info, 60, vkCompareOp(descriptor.compare));
    }
    mem.writeF32(info, 64, descriptor !== undefined && descriptor.lodMinClamp !== undefined ? descriptor.lodMinClamp : 0);
    mem.writeF32(info, 68, descriptor !== undefined && descriptor.lodMaxClamp !== undefined ? descriptor.lodMaxClamp : 32);
    const out = vkTemp(16);
    vkCheck(vkCreateSampler(device.handle, info, 0, out), "vkCreateSampler");
    this.handle = readHandle(out);
    vkRelease(mark);
  }
}

// ---- shader module -----------------------------------------------------------------------------------------

export class VulkanShaderModule {
  label: string;
  source: string;
  // The entries that were translated before. The source is read when one that was not is asked for.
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
    if (!analysis.ok || analysis.checked === null) {
      let text = "";
      for (let i = 0; i < analysis.diagnostics.length; i++) text += "\n  " + formatDiagnostic(analysis.diagnostics[i]!);
      throw gpuError("shader module '" + this.label + "' has errors:" + text);
    }
    this.read = analysis.checked;
    return analysis.checked;
  }
  readyEntry(name: string, stage: string): ReadyStage | undefined {
    for (const entry of this.ready) if (entry.info.name === name && (stage === "" || entry.info.stage === stage)) return entry;
    return undefined;
  }
}

// ---- bind group layout -----------------------------------------------------------------------------------

// 0 buffer, 1 texture, 2 sampler
export interface VkLayoutEntry {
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

function vkStageFlags(visibility: number): number {
  let out = 0;
  if ((visibility & STAGE_VERTEX) !== 0) out = out | 1;
  if ((visibility & STAGE_FRAGMENT) !== 0) out = out | 16;
  if ((visibility & 4) !== 0) out = out | 32;
  return out;
}

export class VulkanBindGroupLayout {
  label: string;
  entries: VkLayoutEntry[];
  device: VulkanDevice;
  handle: number;
  dynamicOffsetCount: number;

  constructor(device: VulkanDevice, descriptor: GPUBindGroupLayoutDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.device = device;
    this.entries = [];
    this.handle = 0;
    this.dynamicOffsetCount = 0;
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
      const entry: VkLayoutEntry = {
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

  // The Vulkan object is created on first use: automatic layouts grow their entries after construction.
  ensure(): number {
    if (this.handle !== 0) return this.handle;
    const mark = vkMark();
    // Automatic layouts have finished collecting entries by this point.
    // The caller supplies offsets in binding order. Only their count is needed.
    let dynamicCount = 0;
    const count = this.entries.length;
    const bindings = vkTemp(count * 24 + 24);
    for (let i = 0; i < count; i++) {
      const e = this.entries[i]!;
      if (e.kind === 0 && e.hasDynamicOffset) dynamicCount++;
      const o = i * 24;
      mem.writeU32(bindings, o, e.binding);
      let type = 0;
      if (e.kind === 0) type = e.bufferType === "uniform" ? (e.hasDynamicOffset ? 8 : 6) : e.hasDynamicOffset ? 9 : 7;
      else if (e.kind === 1) type = 2;
      else type = 0;
      mem.writeU32(bindings, o + 4, type);
      mem.writeU32(bindings, o + 8, 1);
      mem.writeU32(bindings, o + 12, vkStageFlags(e.visibility));
    }
    const info = vkTemp(32);
    mem.writeU32(info, 0, VK_STYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO);
    mem.writeU32(info, 20, count);
    mem.writeUsize(info, 24, bindings);
    const out = vkTemp(16);
    vkCheck(vkCreateDescriptorSetLayout(this.device.handle, info, 0, out), "vkCreateDescriptorSetLayout");
    this.handle = readHandle(out);
    this.dynamicOffsetCount = dynamicCount;
    vkRelease(mark);
    return this.handle;
  }
}

export class VulkanPipelineLayout {
  label: string;
  bindGroupLayouts: VulkanBindGroupLayout[];
  device: VulkanDevice;
  handle: number;

  constructor(device: VulkanDevice, layouts: VulkanBindGroupLayout[], label: string) {
    check(layouts.length <= MAX_BIND_GROUPS, "at most " + MAX_BIND_GROUPS + " bind groups are supported");
    this.label = label;
    this.device = device;
    this.bindGroupLayouts = layouts;
    this.handle = 0;
  }

  ensure(): number {
    if (this.handle !== 0) return this.handle;
    const mark = vkMark();
    const count = this.bindGroupLayouts.length;
    const sets = vkTemp(count * 8 + 8);
    for (let i = 0; i < count; i++) mem.writeUsize(sets, i * 8, this.bindGroupLayouts[i]!.ensure());
    const info = vkTemp(48);
    mem.writeU32(info, 0, VK_STYPE_PIPELINE_LAYOUT_CREATE_INFO);
    mem.writeU32(info, 20, count);
    mem.writeUsize(info, 24, sets);
    const out = vkTemp(16);
    vkCheck(vkCreatePipelineLayout(this.device.handle, info, 0, out), "vkCreatePipelineLayout");
    this.handle = readHandle(out);
    vkRelease(mark);
    return this.handle;
  }

  findEntry(group: number, binding: number): VkLayoutEntry | null {
    if (group >= this.bindGroupLayouts.length) return null;
    const entries = this.bindGroupLayouts[group]!.entries;
    for (let i = 0; i < entries.length; i++) if (entries[i]!.binding === binding) return entries[i]!;
    return null;
  }
}

// ---- bind group -------------------------------------------------------------------------------------------

export interface VkBoundEntry {
  binding: number;
  kind: number;
  buffer: VulkanBuffer | null;
  offset: number;
  size: number;
  textureView: VulkanTextureView | null;
  sampler: VulkanSampler | null;
}

export class VulkanBindGroup {
  label: string;
  layout: VulkanBindGroupLayout;
  entries: VkBoundEntry[];
  handle: number;

  constructor(device: VulkanDevice, descriptor: GPUBindGroupDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    this.layout = bindGroupLayoutOf(descriptor.layout);
    this.entries = [];
    this.handle = 0;
    const layoutEntries = this.layout.entries;
    check(descriptor.entries.length === layoutEntries.length, "bind group has " + descriptor.entries.length + " entries but its layout has " + layoutEntries.length);
    for (let i = 0; i < layoutEntries.length; i++) {
      const le = layoutEntries[i]!;
      let found: GPUBindingResource | null = null;
      for (let k = 0; k < descriptor.entries.length; k++) {
        if (descriptor.entries[k]!.binding === le.binding) found = descriptor.entries[k]!.resource;
      }
      check(found !== null, "bind group is missing binding " + le.binding);
      const bound: VkBoundEntry = { binding: le.binding, kind: le.kind, buffer: null, offset: 0, size: 0, textureView: null, sampler: null };
      const resource = found as GPUBindingResource;
      if (le.kind === 0) {
        check(!(resource instanceof VulkanSampler) && !(resource instanceof VulkanTextureView), "binding " + le.binding + " expects a buffer binding (use bufferBinding())");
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
        bound.sampler = samplerOf(resource);
      }
      this.entries.push(bound);
    }
    this.allocate(device);
  }

  allocate(device: VulkanDevice): void {
    const mark = vkMark();
    const layoutHandle = this.layout.ensure();
    const sets = vkTemp(8);
    mem.writeUsize(sets, 0, layoutHandle);
    const info = vkTemp(40);
    mem.writeU32(info, 0, VK_STYPE_DESCRIPTOR_SET_ALLOCATE_INFO);
    mem.writeUsize(info, 16, device.descriptorPool);
    mem.writeU32(info, 24, 1);
    mem.writeUsize(info, 32, sets);
    const out = vkTemp(16);
    vkCheck(vkAllocateDescriptorSets(device.handle, info, out), "vkAllocateDescriptorSets");
    this.handle = readHandle(out);
    const count = this.entries.length;
    const writes = vkTemp(count * 64 + 64);
    const infos = vkTemp(count * 24 + 24);
    for (let i = 0; i < count; i++) {
      const e = this.entries[i]!;
      const w = i * 64;
      const d = i * 24;
      mem.writeU32(writes, w, VK_STYPE_WRITE_DESCRIPTOR_SET);
      mem.writeUsize(writes, w + 16, this.handle);
      mem.writeU32(writes, w + 24, e.binding);
      mem.writeU32(writes, w + 32, 1);
      if (e.kind === 0) {
        let dynamic = false;
        let storage = false;
        for (let k = 0; k < this.layout.entries.length; k++) {
          const le = this.layout.entries[k]!;
          if (le.binding === e.binding) {
            dynamic = le.hasDynamicOffset;
            storage = le.bufferType !== "uniform";
          }
        }
        mem.writeU32(writes, w + 36, storage ? (dynamic ? 9 : 7) : dynamic ? 8 : 6);
        mem.writeUsize(infos, d, e.buffer!.handle);
        mem.writeUsize(infos, d + 8, e.offset);
        mem.writeUsize(infos, d + 16, e.size);
        mem.writeUsize(writes, w + 48, infos + d);
      } else if (e.kind === 1) {
        mem.writeU32(writes, w + 36, 2);
        mem.writeUsize(infos, d + 8, e.textureView!.handle);
        mem.writeU32(infos, d + 16, VK_LAYOUT_SHADER_READ_ONLY);
        mem.writeUsize(writes, w + 40, infos + d);
      } else {
        mem.writeU32(writes, w + 36, 0);
        mem.writeUsize(infos, d, e.sampler!.handle);
        mem.writeUsize(writes, w + 40, infos + d);
      }
    }
    vkUpdateDescriptorSets(device.handle, count, writes, 0, 0);
    vkRelease(mark);
  }
}

// ---- render pass cache ----------------------------------------------------------------------------------

export interface RenderPassSpec {
  formats: number[];
  loadOps: number[];
  storeOps: number[];
  initial: number[];
  final: number[];
}

// ---- render pipeline ----------------------------------------------------------------------------------------

function pickEntry(m: VulkanShaderModule, name: string | undefined, stage: string): string {
  if (name !== undefined && m.readyEntry(name, stage) !== undefined) return name;
  const fns = m.analyzed().entryPoints;
  let pick = "";
  let count = 0;
  for (let i = 0; i < fns.length; i++) {
    if (fns[i]!.stage !== stage) continue;
    count++;
    if (name !== undefined && fns[i]!.name === name) pick = fns[i]!.name;
    if (name === undefined) pick = fns[i]!.name;
  }
  if (name === undefined && count > 1) throw gpuError("shader module has several " + stage + " entry points; entryPoint is required");
  if (pick === "") throw gpuError("shader module has no " + stage + " entry point" + (name === undefined ? "" : " named '" + name + "'"));
  return pick;
}

function layoutEntryFromResource(r: ResourceInfo, visibility: number): VkLayoutEntry {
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
  const e: VkLayoutEntry = { binding: r.binding, visibility, kind, bufferType: "uniform", hasDynamicOffset: false, sampleType, viewDimension, multisampled, samplerType };
  return e;
}

// READY is the stage that was translated before, null for one that was translated now.
interface VkCompiledStage {
  module: number;
  info: EntryPointInfo;
  ready: ReadyStage | null;
}

function compileStage(device: VulkanDevice, module: VulkanShaderModule, entry: string): VkCompiledStage {
  const ready = module.readyEntry(entry, "");
  if (ready !== undefined) for (const made of device.readyStages) if (made.ready === ready) return made;
  const mark = vkMark();
  let code = 0, bytes = 0, stage: EntryPointInfo;
  if (ready !== undefined) {
    bytes = readyBytes(ready.words);
    code = vkTemp(bytes);
    writeReadyWords(ready.words, code);
    stage = ready.info;
  } else {
    const result = writeSpirv(module.analyzed(), entry);
    if (!result.ok || result.entryPoint === null) {
      let text = "";
      for (let i = 0; i < result.diagnostics.length; i++) text += "\n  " + formatDiagnostic(result.diagnostics[i]!);
      throw gpuError("could not translate shader '" + module.label + "' to SPIR-V:" + text);
    }
    const words = result.words;
    bytes = words.length * 4;
    code = vkTemp(bytes);
    for (let i = 0; i < words.length; i++) mem.writeU32(code, i * 4, words[i]!);
    stage = result.entryPoint;
  }
  const info = vkTemp(40);
  mem.writeU32(info, 0, VK_STYPE_SHADER_MODULE_CREATE_INFO);
  mem.writeUsize(info, 24, bytes);
  mem.writeUsize(info, 32, code);
  const out = vkTemp(16);
  const status = vkCreateShaderModule(device.handle, info, 0, out);
  if (status !== 0) throw gpuError("Vulkan rejected the shader '" + module.label + "' (VkResult " + status + ")");
  const handle = readHandle(out);
  vkRelease(mark);
  const compiled: VkCompiledStage = { module: handle, info: stage, ready: ready === undefined ? null : ready };
  if (ready !== undefined) device.readyStages.push(compiled);
  return compiled;
}

export class VulkanRenderPipeline {
  label: string;
  handle: number;
  layout: VulkanPipelineLayout;
  autoLayouts: VulkanBindGroupLayout[];
  topology: string;
  vertexBufferCount: number;
  isAuto: boolean;
  targetFormats: number[];

  constructor(device: VulkanDevice, descriptor: GPURenderPipelineDescriptor) {
    this.label = descriptor.label === undefined ? "" : descriptor.label;
    const vmodule = shaderModuleOf(descriptor.vertex.module);
    const fmodule = descriptor.fragment !== undefined ? shaderModuleOf(descriptor.fragment.module) : null;
    const vname = pickEntry(vmodule, descriptor.vertex.entryPoint, "vertex");
    const fname = fmodule !== null && descriptor.fragment !== undefined ? pickEntry(fmodule, descriptor.fragment.entryPoint, "fragment") : "";

    this.autoLayouts = [];
    this.isAuto = descriptor.layout === "auto";
    const vs = compileStage(device, vmodule, vname);
    let fs: VkCompiledStage | null = null;
    if (fmodule !== null && fname !== "") fs = compileStage(device, fmodule, fname);
    if (descriptor.layout === "auto") {
      this.layout = this.deriveLayout(device, vs.info, fs === null ? null : fs.info);
    } else {
      this.layout = pipelineLayoutOf(descriptor.layout);
    }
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
    const targets = descriptor.fragment !== undefined ? descriptor.fragment.targets : [];
    this.targetFormats = [];
    for (let i = 0; i < targets.length; i++) {
      const f = vkFormat(targets[i]!.format);
      check(f !== 0, "unsupported color target format '" + targets[i]!.format + "'");
      this.targetFormats.push(f);
    }
    if (fs !== null) {
      for (let i = 0; i < fs.info.outputs.length; i++) {
        const o = fs.info.outputs[i]!;
        if (o.location >= 0) check(o.location < targets.length, "fragment shader writes @location(" + o.location + ") but the pipeline has " + targets.length + " color targets");
      }
    }
    const prim = descriptor.primitive;
    this.topology = prim !== undefined && prim.topology !== undefined ? prim.topology : "triangle-list";
    const cullMode = prim !== undefined && prim.cullMode !== undefined ? prim.cullMode : "none";
    const frontFace = prim !== undefined && prim.frontFace !== undefined ? prim.frontFace : "ccw";

    const pass = device.compatibleRenderPass(this.targetFormats);
    const layoutHandle = this.layout.ensure();

    const mark = vkMark();
    // shader stages
    const stages = vkTemp(96);
    mem.writeU32(stages, 0, VK_STYPE_PIPELINE_SHADER_STAGE_CREATE_INFO);
    mem.writeU32(stages, 20, 1);
    mem.writeUsize(stages, 24, vs.module);
    mem.writeUsize(stages, 32, vkTempString(vname));
    let stageCount = 1;
    if (fs !== null) {
      mem.writeU32(stages, 48, VK_STYPE_PIPELINE_SHADER_STAGE_CREATE_INFO);
      mem.writeU32(stages, 48 + 20, 16);
      mem.writeUsize(stages, 48 + 24, fs.module);
      mem.writeUsize(stages, 48 + 32, vkTempString(fname));
      stageCount = 2;
    }
    // vertex input
    let attributeCount = 0;
    for (let b = 0; b < buffers.length; b++) attributeCount += buffers[b]!.attributes.length;
    const bindingDescs = vkTemp(buffers.length * 12 + 12);
    const attrDescs = vkTemp(attributeCount * 16 + 16);
    let ai = 0;
    for (let b = 0; b < buffers.length; b++) {
      const buf = buffers[b]!;
      mem.writeU32(bindingDescs, b * 12, b);
      mem.writeU32(bindingDescs, b * 12 + 4, buf.arrayStride);
      mem.writeU32(bindingDescs, b * 12 + 8, buf.stepMode === "instance" ? 1 : 0);
      for (let a = 0; a < buf.attributes.length; a++) {
        const attr = buf.attributes[a]!;
        const fmt = vkVertexFormat(attr.format);
        check(fmt !== 0, "unsupported vertex format '" + attr.format + "'");
        mem.writeU32(attrDescs, ai * 16, attr.shaderLocation);
        mem.writeU32(attrDescs, ai * 16 + 4, b);
        mem.writeU32(attrDescs, ai * 16 + 8, fmt);
        mem.writeU32(attrDescs, ai * 16 + 12, attr.offset);
        ai++;
      }
    }
    const vertexInput = vkTemp(48);
    mem.writeU32(vertexInput, 0, VK_STYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO);
    mem.writeU32(vertexInput, 20, buffers.length);
    mem.writeUsize(vertexInput, 24, bindingDescs);
    mem.writeU32(vertexInput, 32, attributeCount);
    mem.writeUsize(vertexInput, 40, attrDescs);
    const inputAssembly = vkTemp(32);
    mem.writeU32(inputAssembly, 0, VK_STYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO);
    mem.writeU32(inputAssembly, 20, vkTopology(this.topology));
    const viewport = vkTemp(48);
    mem.writeU32(viewport, 0, VK_STYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO);
    mem.writeU32(viewport, 20, 1);
    mem.writeU32(viewport, 32, 1);
    const raster = vkTemp(64);
    mem.writeU32(raster, 0, VK_STYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO);
    mem.writeU32(raster, 32, cullMode === "front" ? 1 : cullMode === "back" ? 2 : 0);
    mem.writeU32(raster, 36, frontFace === "cw" ? 1 : 0);
    mem.writeF32(raster, 56, 1);
    const multisample = vkTemp(48);
    mem.writeU32(multisample, 0, VK_STYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO);
    mem.writeU32(multisample, 20, 1);
    // color blend
    const attachments = vkTemp(targets.length * 32 + 32);
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      const o = i * 32;
      mem.writeU32(attachments, o + 28, t.writeMask === undefined ? 0xf : t.writeMask);
      if (t.blend !== undefined) {
        const c = t.blend.color;
        const a = t.blend.alpha;
        mem.writeU32(attachments, o, 1);
        mem.writeU32(attachments, o + 4, vkBlendFactor(c.srcFactor === undefined ? "one" : c.srcFactor));
        mem.writeU32(attachments, o + 8, vkBlendFactor(c.dstFactor === undefined ? "zero" : c.dstFactor));
        mem.writeU32(attachments, o + 12, vkBlendOperation(c.operation === undefined ? "add" : c.operation));
        mem.writeU32(attachments, o + 16, vkBlendFactor(a.srcFactor === undefined ? "one" : a.srcFactor));
        mem.writeU32(attachments, o + 20, vkBlendFactor(a.dstFactor === undefined ? "zero" : a.dstFactor));
        mem.writeU32(attachments, o + 24, vkBlendOperation(a.operation === undefined ? "add" : a.operation));
      }
    }
    const blend = vkTemp(56);
    mem.writeU32(blend, 0, VK_STYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO);
    mem.writeU32(blend, 28, targets.length);
    mem.writeUsize(blend, 32, attachments);
    const dynamicStates = vkTemp(16);
    mem.writeU32(dynamicStates, 0, 0); // VIEWPORT
    mem.writeU32(dynamicStates, 4, 1); // SCISSOR
    mem.writeU32(dynamicStates, 8, 4); // BLEND_CONSTANTS
    const dynamic = vkTemp(32);
    mem.writeU32(dynamic, 0, VK_STYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO);
    mem.writeU32(dynamic, 20, 3);
    mem.writeUsize(dynamic, 24, dynamicStates);

    const info = vkTemp(144);
    mem.writeU32(info, 0, VK_STYPE_GRAPHICS_PIPELINE_CREATE_INFO);
    mem.writeU32(info, 20, stageCount);
    mem.writeUsize(info, 24, stages);
    mem.writeUsize(info, 32, vertexInput);
    mem.writeUsize(info, 40, inputAssembly);
    mem.writeUsize(info, 56, viewport);
    mem.writeUsize(info, 64, raster);
    mem.writeUsize(info, 72, multisample);
    mem.writeUsize(info, 88, blend);
    mem.writeUsize(info, 96, dynamic);
    mem.writeUsize(info, 104, layoutHandle);
    mem.writeUsize(info, 112, pass);
    mem.writeU32(info, 120, 0);
    mem.writeU32(info, 140, 0xffffffff);
    const out = vkTemp(16);
    const status = vkCreateGraphicsPipelines(device.handle, device.pipelines.handle, 1, info, 0, out);
    if (vs.ready === null) vkDestroyShaderModule(device.handle, vs.module, 0);
    if (fs !== null && fs.ready === null) vkDestroyShaderModule(device.handle, fs.module, 0);
    if (status !== 0) throw gpuError("Vulkan could not create the render pipeline '" + this.label + "' (VkResult " + status + ")");
    this.handle = readHandle(out);
    vkRelease(mark);
  }

  deriveLayout(device: VulkanDevice, vs: EntryPointInfo, fs: EntryPointInfo | null): VulkanPipelineLayout {
    const groups: VulkanBindGroupLayout[] = [];
    const add = (ep: EntryPointInfo, stageBit: number): void => {
      for (let k = 0; k < ep.resources.length; k++) {
        const res = ep.resources[k]!;
        while (groups.length <= res.group) groups.push(new VulkanBindGroupLayout(device, { entries: [] }));
        const g = groups[res.group]!;
        let existing: VkLayoutEntry | null = null;
        for (let q = 0; q < g.entries.length; q++) if (g.entries[q]!.binding === res.binding) existing = g.entries[q]!;
        if (existing !== null) existing.visibility = existing.visibility | stageBit;
        else g.entries.push(layoutEntryFromResource(res, stageBit));
      }
    };
    add(vs, STAGE_VERTEX);
    if (fs !== null) add(fs, STAGE_FRAGMENT);
    this.autoLayouts = groups;
    return new VulkanPipelineLayout(device, groups, "auto");
  }

  validateResources(info: EntryPointInfo, stageBit: number): void {
    for (let i = 0; i < info.resources.length; i++) {
      const r = info.resources[i]!;
      const found = this.layout.findEntry(r.group, r.binding);
      check(found !== null, "shader uses @group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') which the pipeline layout does not define");
      const s = found as VkLayoutEntry;
      const want = r.kind === "uniform-buffer" ? 0 : r.kind === "texture" ? 1 : 2;
      check(s.kind === want, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') has a different resource type in the layout");
      check((s.visibility & stageBit) !== 0, "@group(" + r.group + ") @binding(" + r.binding + ") ('" + r.name + "') is not visible to this shader stage in the layout");
    }
  }

  getBindGroupLayout(index: number): VulkanBindGroupLayout {
    check(index >= 0 && index < this.layout.bindGroupLayouts.length, "bind group layout " + index + " does not exist");
    return this.layout.bindGroupLayouts[index]!;
  }
}

// ---- command encoding ----------------------------------------------------------------------------------------------

export class VulkanCommandBuffer {
  owner: VulkanDevice;
  label: string;
  handle: number;
  surfaces: VulkanSurface[];
  framebuffers: number[];
  staging: VulkanRawBuffer[];
  submitted: boolean;

  constructor(owner: VulkanDevice, handle: number, surfaces: VulkanSurface[], framebuffers: number[], staging: VulkanRawBuffer[]) {
    this.owner = owner;
    this.label = "";
    this.handle = handle;
    this.surfaces = surfaces;
    this.framebuffers = framebuffers;
    this.staging = staging;
    this.submitted = false;
  }
}

function indexSize(format: string): number {
  return format === "uint16" ? 2 : 4;
}

export class VulkanRenderPassEncoder {
  label: string;
  parent: VulkanCommandEncoder;
  cb: number;
  textures: VulkanTexture[];
  pipeline: VulkanRenderPipeline | null;
  bindGroups: (VulkanBindGroup | null)[];
  dynamicOffsets: number[][];
  dirtyGroups: boolean[];
  vertexBufferSet: boolean[];
  indexBuffer: VulkanBuffer | null;
  indexFormat: string;
  indexOffset: number;
  ended: boolean;

  constructor(parent: VulkanCommandEncoder, textures: VulkanTexture[]) {
    this.label = "";
    this.parent = parent;
    this.cb = parent.cb;
    this.textures = textures;
    this.pipeline = null;
    this.bindGroups = [null, null, null, null];
    this.dynamicOffsets = [[], [], [], []];
    this.dirtyGroups = [false, false, false, false];
    this.vertexBufferSet = [false, false, false, false, false, false, false, false];
    this.indexBuffer = null;
    this.indexFormat = "uint32";
    this.indexOffset = 0;
    this.ended = false;
  }

  setPipeline(pipeline: VulkanRenderPipeline): void {
    check(!this.ended, "render pass has ended");
    // The bind groups stay bound from a pipeline to another of the same layout.
    const keeps = this.pipeline !== null && this.pipeline.layout === pipeline.layout;
    this.pipeline = pipeline;
    vkCmdBindPipeline(this.cb, 0, pipeline.handle);
    if (!keeps) for (let g = 0; g < MAX_BIND_GROUPS; g++) this.dirtyGroups[g] = true;
  }

  setBindGroup(index: number, bindGroup: VulkanBindGroup, dynamicOffsets?: number[]): void {
    check(!this.ended, "render pass has ended");
    if (!(index >= 0 && index < MAX_BIND_GROUPS)) throw gpuError("bind group index " + index + " is out of range");
    this.bindGroups[index] = bindGroup;
    this.dynamicOffsets[index] = dynamicOffsets === undefined ? [] : dynamicOffsets;
    this.dirtyGroups[index] = true;
  }

  setVertexBuffer(slot: number, buffer: VulkanBuffer, offset?: number, size?: number): void {
    check(!this.ended, "render pass has ended");
    if (!(slot >= 0 && slot < MAX_VERTEX_BUFFERS)) throw gpuError("vertex buffer slot " + slot + " is out of range");
    check((buffer.usage & 0x20) !== 0, "buffer lacks VERTEX usage");
    const mark = vkMark();
    const handles = vkTemp(8);
    const offsets = vkTemp(8);
    mem.writeUsize(handles, 0, buffer.handle);
    mem.writeUsize(offsets, 0, offset === undefined ? 0 : offset);
    vkCmdBindVertexBuffers(this.cb, slot, 1, handles, offsets);
    vkRelease(mark);
    this.vertexBufferSet[slot] = true;
  }

  setIndexBuffer(buffer: VulkanBuffer, format: GPUIndexFormat, offset?: number, size?: number): void {
    check(!this.ended, "render pass has ended");
    check((buffer.usage & 0x10) !== 0, "buffer lacks INDEX usage");
    this.indexBuffer = buffer;
    this.indexFormat = format;
    this.indexOffset = offset === undefined ? 0 : offset;
    vkCmdBindIndexBuffer(this.cb, buffer.handle, this.indexOffset, format === "uint16" ? 0 : 1);
  }

  // Flipped so that WebGPU's clip space (y up) and top-left framebuffer origin hold.
  setViewport(x: number, y: number, width: number, height: number, minDepth: number, maxDepth: number): void {
    check(!this.ended, "render pass has ended");
    const mark = vkMark();
    const v = vkTemp(24);
    mem.writeF32(v, 0, x);
    mem.writeF32(v, 4, y + height);
    mem.writeF32(v, 8, width);
    mem.writeF32(v, 12, -height);
    mem.writeF32(v, 16, minDepth);
    mem.writeF32(v, 20, maxDepth);
    vkCmdSetViewport(this.cb, 0, 1, v);
    vkRelease(mark);
  }

  setScissorRect(x: number, y: number, width: number, height: number): void {
    check(!this.ended, "render pass has ended");
    const mark = vkMark();
    const r = vkTemp(16);
    mem.writeI32(r, 0, x);
    mem.writeI32(r, 4, y);
    mem.writeU32(r, 8, width);
    mem.writeU32(r, 12, height);
    vkCmdSetScissor(this.cb, 0, 1, r);
    vkRelease(mark);
  }

  setBlendConstant(color: GPUColor): void {
    const mark = vkMark();
    const c = vkTemp(16);
    mem.writeF32(c, 0, color.r);
    mem.writeF32(c, 4, color.g);
    mem.writeF32(c, 8, color.b);
    mem.writeF32(c, 12, color.a);
    vkCmdSetBlendConstants(this.cb, c);
    vkRelease(mark);
  }

  flush(): void {
    const pipeline = this.pipeline;
    if (pipeline === null) throw gpuError("no render pipeline is set");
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

  applyGroup(pipeline: VulkanRenderPipeline, group: number, bg: VulkanBindGroup): void {
    const layoutHandle = pipeline.layout.ensure();
    const layout = pipeline.layout.bindGroupLayouts[group];
    const offsets = this.dynamicOffsets[group];
    if (layout === undefined || offsets === undefined) throw gpuError("bind group " + group + " is not set");
    const dynCount = layout.dynamicOffsetCount;
    if (offsets.length < dynCount) throw gpuError("bind group " + group + " needs " + dynCount + " dynamic offsets");
    const mark = vkMark();
    const sets = vkTemp(8);
    mem.writeUsize(sets, 0, bg.handle);
    const dyn = dynCount === 0 ? 0 : vkTemp(dynCount * 4);
    for (let i = 0; i < dynCount; i++) mem.writeU32(dyn, i * 4, offsets[i]!);
    vkCmdBindDescriptorSets(this.cb, 0, layoutHandle, group, 1, sets, dynCount, dyn);
    vkRelease(mark);
  }

  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void {
    check(!this.ended, "render pass has ended");
    this.flush();
    vkCmdDraw(this.cb, vertexCount, instanceCount === undefined ? 1 : instanceCount, firstVertex === undefined ? 0 : firstVertex, firstInstance === undefined ? 0 : firstInstance);
  }

  drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void {
    check(!this.ended, "render pass has ended");
    check(this.indexBuffer !== null, "no index buffer is set");
    this.flush();
    vkCmdDrawIndexed(this.cb, indexCount, instanceCount === undefined ? 1 : instanceCount, firstIndex === undefined ? 0 : firstIndex, baseVertex === undefined ? 0 : baseVertex, firstInstance === undefined ? 0 : firstInstance);
  }

  end(): void {
    check(!this.ended, "render pass has already ended");
    this.ended = true;
    vkCmdEndRenderPass(this.cb);
  }
}

export class VulkanCommandEncoder {
  label: string;
  device: VulkanDevice;
  cb: number;
  surfaces: VulkanSurface[];
  framebuffers: number[];
  staging: VulkanRawBuffer[];
  finished: boolean;

  constructor(device: VulkanDevice, descriptor?: GPUObjectDescriptorBase) {
    this.label = descriptor !== undefined && descriptor.label !== undefined ? descriptor.label : "";
    this.device = device;
    this.surfaces = [];
    this.framebuffers = [];
    this.staging = [];
    this.finished = false;
    this.cb = device.beginCommandBuffer(true);
  }

  beginRenderPass(descriptor: GPURenderPassDescriptor): VulkanRenderPassEncoder {
    check(!this.finished, "command encoder is finished");
    const attachments = descriptor.colorAttachments;
    check(attachments.length > 0, "a render pass needs at least one color attachment");
    const spec: RenderPassSpec = { formats: [], loadOps: [], storeOps: [], initial: [], final: [] };
    const views: VulkanTextureView[] = [];
    const textures: VulkanTexture[] = [];
    for (let i = 0; i < attachments.length; i++) {
      const a = attachments[i]!;
      const view = textureViewOf(a.view);
      const tex = view.texture;
      check((tex.usage & 16) !== 0, "render pass attachment " + i + " lacks RENDER_ATTACHMENT usage");
      views.push(view);
      textures.push(tex);
      spec.formats.push(vkFormat(view.format));
      spec.loadOps.push(a.loadOp === "clear" ? 1 : 0);
      spec.storeOps.push(a.storeOp === "store" ? 0 : 1);
      spec.initial.push(a.loadOp === "clear" ? VK_LAYOUT_UNDEFINED : tex.layout);
      spec.final.push(tex.swapchainIndex >= 0 ? VK_LAYOUT_PRESENT_SRC : tex.home);
      if (tex.swapchainIndex >= 0 && tex.surface !== null && this.surfaces.indexOf(tex.surface) < 0) this.surfaces.push(tex.surface);
    }
    const pass = this.device.renderPassFor(spec);
    const first = views[0];
    if (first === undefined) throw new Error("missing color attachment");
    const width = first.width;
    const height = first.height;
    const mark = vkMark();
    const image = first.texture;
    const cache = views.length === 1 && image.cachedView === first ? image.imageFramebuffer : null;
    let framebuffer = cache === null ? 0 : cache.lookup(pass);
    if (framebuffer === 0) {
      const handles = vkTemp(views.length * 8 + 8);
      for (let i = 0; i < views.length; i++) {
        const view = views[i];
        if (view === undefined) throw new Error("missing framebuffer view");
        mem.writeUsize(handles, i * 8, view.handle);
      }
      const fb = vkTemp(64);
      mem.writeU32(fb, 0, VK_STYPE_FRAMEBUFFER_CREATE_INFO);
      mem.writeUsize(fb, 24, pass);
      mem.writeU32(fb, 32, views.length);
      mem.writeUsize(fb, 40, handles);
      mem.writeU32(fb, 48, width);
      mem.writeU32(fb, 52, height);
      mem.writeU32(fb, 56, 1);
      const out = vkTemp(16);
      vkCheck(vkCreateFramebuffer(this.device.handle, fb, 0, out), "vkCreateFramebuffer");
      framebuffer = readHandle(out);
      if (cache === null || !cache.retain(pass, framebuffer)) {
        this.framebuffers.push(framebuffer);
      } else if (image.surface !== null) {
        image.surface.framebuffersRetained++;
      }
    } else if (image.surface !== null) {
      image.surface.framebufferHits++;
    }

    const clears = vkTemp(attachments.length * 16 + 16);
    for (let i = 0; i < attachments.length; i++) {
      const c = attachments[i]!.clearValue;
      if (c !== undefined) {
        mem.writeF32(clears, i * 16, c.r);
        mem.writeF32(clears, i * 16 + 4, c.g);
        mem.writeF32(clears, i * 16 + 8, c.b);
        mem.writeF32(clears, i * 16 + 12, c.a);
      }
    }
    const begin = vkTemp(64);
    mem.writeU32(begin, 0, VK_STYPE_RENDER_PASS_BEGIN_INFO);
    mem.writeUsize(begin, 16, pass);
    mem.writeUsize(begin, 24, framebuffer);
    mem.writeU32(begin, 40, width);
    mem.writeU32(begin, 44, height);
    mem.writeU32(begin, 48, attachments.length);
    mem.writeUsize(begin, 56, clears);
    vkCmdBeginRenderPass(this.cb, begin, 0);
    // Defaults: the whole attachment, flipped viewport.
    const viewport = vkTemp(24);
    mem.writeF32(viewport, 4, height);
    mem.writeF32(viewport, 8, width);
    mem.writeF32(viewport, 12, -height);
    mem.writeF32(viewport, 20, 1);
    vkCmdSetViewport(this.cb, 0, 1, viewport);
    const scissor = vkTemp(16);
    mem.writeU32(scissor, 8, width);
    mem.writeU32(scissor, 12, height);
    vkCmdSetScissor(this.cb, 0, 1, scissor);
    vkRelease(mark);

    for (let i = 0; i < textures.length; i++) textures[i]!.layout = spec.final[i]!;
    return new VulkanRenderPassEncoder(this, textures);
  }

  copyBufferToBuffer(source: VulkanBuffer, sourceOffset: number, destination: VulkanBuffer, destinationOffset: number, size: number): void {
    check(!this.finished, "command encoder is finished");
    check((source.usage & 4) !== 0, "copy source buffer lacks COPY_SRC usage");
    check((destination.usage & 8) !== 0, "copy destination buffer lacks COPY_DST usage");
    check(size % 4 === 0 && sourceOffset % 4 === 0 && destinationOffset % 4 === 0, "buffer copies must be 4-byte aligned");
    const mark = vkMark();
    const region = vkTemp(24);
    mem.writeUsize(region, 0, sourceOffset);
    mem.writeUsize(region, 8, destinationOffset);
    mem.writeUsize(region, 16, size);
    vkCmdCopyBuffer(this.cb, source.handle, destination.handle, 1, region);
    vkRelease(mark);
    this.device.memoryBarrier(this.cb);
  }

  imageCopyRegion(buffer: GPUImageCopyBuffer, tex: VulkanTexture, texCopy: GPUImageCopyTexture, copySize: GPUExtent3D): number {
    const bpt = vkBytesPerTexel(tex.format);
    check(bpt > 0, "unsupported copy format '" + tex.format + "'");
    const w = extentWidth(copySize);
    const h = extentHeight(copySize);
    const d = extentDepth(copySize);
    check(buffer.bytesPerRow >= w * bpt, "bytesPerRow is smaller than one row of texels");
    check(buffer.bytesPerRow % bpt === 0, "bytesPerRow must be a multiple of the texel size");
    const origin = texCopy.origin === undefined ? null : texCopy.origin;
    const region = vkTemp(56);
    mem.writeUsize(region, 0, buffer.offset === undefined ? 0 : buffer.offset);
    mem.writeU32(region, 8, buffer.bytesPerRow / bpt);
    mem.writeU32(region, 12, buffer.rowsPerImage === undefined ? h : buffer.rowsPerImage);
    mem.writeU32(region, 16, tex.aspect);
    mem.writeU32(region, 20, texCopy.mipLevel === undefined ? 0 : texCopy.mipLevel);
    const z = origin !== null && origin.z !== undefined ? origin.z : 0;
    if (tex.dimension === "3d") {
      mem.writeU32(region, 24, 0);
      mem.writeU32(region, 28, 1);
      mem.writeI32(region, 40, z);
      mem.writeU32(region, 52, d);
    } else {
      mem.writeU32(region, 24, z);
      mem.writeU32(region, 28, d);
      mem.writeU32(region, 52, 1);
    }
    mem.writeI32(region, 32, origin !== null && origin.x !== undefined ? origin.x : 0);
    mem.writeI32(region, 36, origin !== null && origin.y !== undefined ? origin.y : 0);
    mem.writeU32(region, 44, w);
    mem.writeU32(region, 48, h);
    return region;
  }

  copyTextureToBuffer(source: GPUImageCopyTexture, destination: GPUImageCopyBuffer, copySize: GPUExtent3D): void {
    check(!this.finished, "command encoder is finished");
    const tex = textureOf(source.texture);
    const buf = bufferOf(destination.buffer);
    check((tex.usage & 1) !== 0, "copy source texture lacks COPY_SRC usage");
    check((buf.usage & 8) !== 0, "copy destination buffer lacks COPY_DST usage");
    check(destination.bytesPerRow % 256 === 0, "bytesPerRow must be a multiple of 256 for texture-to-buffer copies");
    const mark = vkMark();
    const region = this.imageCopyRegion(destination, tex, source, copySize);
    const resting = tex.layout;
    tex.useLayout(this.cb, VK_LAYOUT_TRANSFER_SRC);
    vkCmdCopyImageToBuffer(this.cb, tex.image, VK_LAYOUT_TRANSFER_SRC, buf.handle, 1, region);
    tex.useLayout(this.cb, resting === VK_LAYOUT_UNDEFINED ? tex.home : resting);
    vkRelease(mark);
    this.device.memoryBarrier(this.cb);
  }

  copyBufferToTexture(source: GPUImageCopyBuffer, destination: GPUImageCopyTexture, copySize: GPUExtent3D): void {
    check(!this.finished, "command encoder is finished");
    const tex = textureOf(destination.texture);
    const buf = bufferOf(source.buffer);
    check((tex.usage & 2) !== 0, "copy destination texture lacks COPY_DST usage");
    check((buf.usage & 4) !== 0, "copy source buffer lacks COPY_SRC usage");
    const mark = vkMark();
    const region = this.imageCopyRegion(source, tex, destination, copySize);
    const resting = tex.layout;
    tex.useLayout(this.cb, VK_LAYOUT_TRANSFER_DST);
    vkCmdCopyBufferToImage(this.cb, buf.handle, tex.image, VK_LAYOUT_TRANSFER_DST, 1, region);
    tex.useLayout(this.cb, resting === VK_LAYOUT_UNDEFINED ? tex.home : resting);
    vkRelease(mark);
    this.device.memoryBarrier(this.cb);
  }

  finish(): VulkanCommandBuffer {
    check(!this.finished, "command encoder is already finished");
    this.finished = true;
    vkCheck(vkEndCommandBuffer(this.cb), "vkEndCommandBuffer");
    return new VulkanCommandBuffer(this.device, this.cb, this.surfaces, this.framebuffers, this.staging);
  }
}

// ---- queue ------------------------------------------------------------------------------------------------------------

export class VulkanQueue {
  label: string;
  handle: number;
  device: VulkanDevice;
  // Where the last `submit` spent its time (microseconds): vkQueueSubmit, the fence wait, the present.
  lastSubmitMicros: number;
  lastWaitMicros: number;
  lastRetireMicros: number;
  lastPresentMicros: number;
  // The one submission that may be in flight: `submit` returns once the GPU has the work, and whatever
  // the CPU does next that the GPU could still be reading or writing (a buffer write, a map, a destroy,
  // the next acquire or submit) first calls `completePending`. Its command buffer, framebuffers and
  // staging buffers are retired then. Only the completed native handle can be reused.
  pending: VulkanCommandBuffer | null;
  // The texture writes since the last submit, in a command buffer of their own that goes right before the next one (0 = none), and those in
  // flight. Their texels wait in the last of `stages`, up to `stageUsed`; `staged`: the bytes of all of them.
  uploads: number;
  flyingUploads: number;
  stages: VulkanRawBuffer[];
  stageUsed: number;
  staged: number;
  // How many times it sent work.
  rounds: number;

  constructor(device: VulkanDevice, handle: number) {
    this.label = "";
    this.device = device;
    this.handle = handle;
    this.lastSubmitMicros = 0;
    this.lastWaitMicros = 0;
    this.lastRetireMicros = 0;
    this.lastPresentMicros = 0;
    this.pending = null;
    this.uploads = 0;
    this.flyingUploads = 0;
    this.stages = [];
    this.stageUsed = 0;
    this.staged = 0;
    this.rounds = 0;
  }

  // Waits for the submission in flight, if any, and releases what it held. Cheap when nothing is pending.
  completePending(): void {
    const cb = this.pending, uploads = this.flyingUploads;
    if (cb === null && uploads === 0) return;
    this.pending = null;
    this.flyingUploads = 0;
    const dev = this.device;
    const mark = vkMark();
    const fences = vkTemp(8);
    mem.writeUsize(fences, 0, dev.fence);
    const t0 = vkNowMicros();
    const waited = vkWaitForFences(dev.handle, 1, fences, 1, TIMEOUT_NS);
    const waitedAt = vkNowMicros();
    this.lastWaitMicros = this.lastWaitMicros + (waitedAt - t0);
    vkCheck(waited, "vkWaitForFences");
    vkCheck(vkResetFences(dev.handle, 1, fences), "vkResetFences");
    vkRelease(mark);
    if (cb !== null) {
      for (let i = 0; i < cb.framebuffers.length; i++) vkDestroyFramebuffer(dev.handle, cb.framebuffers[i]!, 0);
      for (let i = 0; i < cb.staging.length; i++) cb.staging[i]!.destroy(dev);
      const handle = cb.handle;
      cb.handle = 0;
      if (dev.destroyed || !dev.completedCommand.retain(handle)) dev.freeCommandBuffer(handle);
    }
    if (uploads !== 0) dev.freeCommandBuffer(uploads);
    if (this.uploads === 0) this.restStages(STAGE_KEPT);
    this.lastRetireMicros += vkNowMicros() - waitedAt;
  }
  // The same, with the texture writes that no submit took yet: for what must find the GPU with nothing left to do.
  settle(): void {
    this.sendUploads();
    this.completePending();
  }

  // The command buffer of the texture writes.
  uploadList(): number {
    if (this.uploads === 0) {
      // The stages are free once the submission that read them is over.
      this.completePending();
      this.uploads = this.device.beginCommandBuffer(false);
      this.stageUsed = 0;
      this.staged = 0;
    }
    return this.uploads;
  }
  // Where BYTES of texels go until the GPU copies them: the offset in the last of `stages`.
  private stageRoom(bytes: number): number {
    if (this.uploads !== 0 && this.staged + bytes > STAGED_MOST) this.sendUploads();
    this.uploadList();
    this.staged += bytes;
    // Of every size of texel, and what the GPUs of phones like best.
    const last = this.stages[this.stages.length - 1], at = (this.stageUsed + 255) & -256;
    if (last !== undefined && at + bytes <= last.size) {
      this.stageUsed = at + bytes;
      return at;
    }
    this.stages.push(new VulkanRawBuffer(this.device, Math.max(Math.ceil(bytes / 4) * 4, last === undefined ? STAGE_FIRST : Math.min(last.size * 2, STAGE_KEPT)), 3));
    this.stageUsed = bytes;
    return 0;
  }
  // Lets the stages go but for the last one, when it is not larger than MOST.
  private restStages(most: number): void {
    const last = this.stages.pop();
    for (const stage of this.stages) stage.destroy(this.device);
    this.stages = [];
    if (last === undefined) return;
    if (last.size <= most) this.stages.push(last); else last.destroy(this.device);
  }
  // Sends the texture writes on their own, without waiting for them.
  private sendUploads(): void {
    const uploads = this.uploads;
    if (uploads === 0) return;
    this.completePending();
    this.uploads = 0;
    vkCheck(vkEndCommandBuffer(uploads), "vkEndCommandBuffer");
    const mark = vkMark(), cbs = vkTemp(8), submit = vkTemp(72);
    mem.writeUsize(cbs, 0, uploads);
    mem.writeU32(submit, 0, VK_STYPE_SUBMIT_INFO);
    mem.writeU32(submit, 40, 1);
    mem.writeUsize(submit, 48, cbs);
    vkCheck(vkQueueSubmit(this.handle, 1, submit, this.device.fence), "vkQueueSubmit");
    vkRelease(mark);
    this.flyingUploads = uploads;
    this.rounds++;
  }
  // What the device had is let go. Nothing is in flight.
  dropStages(): void { this.restStages(-1); }

  // Submits one command buffer and presents the surface it rendered into; it does not wait for the GPU.
  submitOne(cb: VulkanCommandBuffer): void {
    const dev = this.device;
    check(cb.owner === dev, "command buffer belongs to a different device");
    check(!cb.submitted, "a command buffer can only be submitted once");
    cb.submitted = true;
    // One fence, one pool: the previous submission is finished before the next goes in.
    this.completePending();
    this.lastWaitMicros = 0;
    this.lastRetireMicros = 0;
    // A write of the queue comes before what is submitted after it.
    const uploads = this.uploads;
    this.uploads = 0;
    if (uploads !== 0) vkCheck(vkEndCommandBuffer(uploads), "vkEndCommandBuffer");
    const mark = vkMark();
    const cbs = vkTemp(16);
    mem.writeUsize(cbs, 0, uploads === 0 ? cb.handle : uploads);
    mem.writeUsize(cbs, 8, cb.handle);
    const submit = vkTemp(72);
    mem.writeU32(submit, 0, VK_STYPE_SUBMIT_INFO);
    let surface: VulkanSurface | null = null;
    if (cb.surfaces.length > 0) surface = cb.surfaces[0]!;
    const waitSem = vkTemp(8);
    const waitStage = vkTemp(8);
    const signalSem = vkTemp(8);
    if (surface !== null) {
      check(surface.acquisition.image >= 0, "cannot submit without acquiring");
      mem.writeUsize(waitSem, 0, surface.acquisition.next);
      mem.writeU32(waitStage, 0, 0x400);
      mem.writeUsize(signalSem, 0, surface.renderDoneSemaphore);
      mem.writeU32(submit, 16, 1);
      mem.writeUsize(submit, 24, waitSem);
      mem.writeUsize(submit, 32, waitStage);
      mem.writeU32(submit, 56, 1);
      mem.writeUsize(submit, 64, signalSem);
    }
    mem.writeU32(submit, 40, uploads === 0 ? 1 : 2);
    mem.writeUsize(submit, 48, cbs);
    const t0 = vkNowMicros();
    vkCheck(vkQueueSubmit(this.handle, 1, submit, dev.fence), "vkQueueSubmit");
    const t1 = vkNowMicros();
    vkRelease(mark);
    this.pending = cb;
    this.flyingUploads = uploads;
    this.rounds++;
    // The swapchain image is presented behind the render-done semaphore: the GPU orders it after the work.
    if (surface !== null) surface.present(this);
    const t2 = vkNowMicros();
    this.lastSubmitMicros = t1 - t0;
    this.lastPresentMicros = t2 - t1;
  }

  submit(commandBuffers: VulkanCommandBuffer[]): void {
    for (let i = 0; i < commandBuffers.length; i++) {
      const cb = commandBuffers[i]!;
      this.submitOne(cb);
    }
  }

  writeBuffer(
    buffer: VulkanBuffer,
    bufferOffset: number,
    data: ArrayBuffer | Float32Array | Uint32Array | Int32Array | Uint8Array | Uint16Array,
    dataOffset?: number,
    size?: number,
  ): void {
    check((buffer.usage & 8) !== 0, "buffer lacks COPY_DST usage");
    this.completePending();
    const target = buffer.contents;
    const start = dataOffset === undefined ? 0 : dataOffset;
    if (data instanceof Float32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeF32(target, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Uint32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU32(target, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Int32Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 4 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeI32(target, bufferOffset + i * 4, data[start + i]!);
    } else if (data instanceof Uint16Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count * 2 <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU16(target, bufferOffset + i * 2, data[start + i]!);
    } else if (data instanceof Uint8Array) {
      const count = size === undefined ? data.length - start : size;
      check(bufferOffset + count <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(target, bufferOffset + i, data[start + i]!);
    } else {
      const bytes = new Uint8Array(data as ArrayBuffer);
      const count = size === undefined ? bytes.length - start : size;
      check(bufferOffset + count <= buffer.size, "writeBuffer exceeds the buffer size");
      for (let i = 0; i < count; i++) mem.writeU8(target, bufferOffset + i, bytes[start + i]!);
    }
  }

  writeBufferFromPointer(buffer: VulkanBuffer, bufferOffset: number, src: ptr, size: number): void {
    this.completePending();
    check((buffer.usage & 8) !== 0, "buffer lacks COPY_DST usage");
    check(bufferOffset + size <= buffer.size, "writeBuffer exceeds the buffer size");
    mem.copy(buffer.contents + bufferOffset, src, size);
  }

  writeTexture(destination: GPUImageCopyTexture, data: ArrayBuffer | Uint8Array, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
    this.writeTextureFromPointer(destination, mem.bytes(bytes), dataLayout, size);
  }

  writeTextureFromPointer(destination: GPUImageCopyTexture, src: ptr, dataLayout: GPUImageDataLayout, size: GPUExtent3D): void {
    const tex = textureOf(destination.texture);
    check((tex.usage & 2) !== 0, "texture lacks COPY_DST usage");
    const bpt = vkBytesPerTexel(tex.format);
    check(bpt > 0, "unsupported upload format '" + tex.format + "'");
    const w = extentWidth(size);
    const h = extentHeight(size);
    const d = extentDepth(size);
    const rowBytes = w * bpt;
    const srcRow = dataLayout.bytesPerRow;
    const srcOffset = dataLayout.offset === undefined ? 0 : dataLayout.offset;
    const rows = dataLayout.rowsPerImage === undefined ? h : dataLayout.rowsPerImage;
    // Tightly packed staging copy: the Vulkan side then needs no row-pitch rule. The GPU copies it with the next submit.
    const at = this.stageRoom(rowBytes * h * d), stage = this.stages[this.stages.length - 1], cb = this.uploads;
    if (stage === undefined) throw new Error("WebGPU/Vulkan: no room for a texture write");
    // `src` may be an opaque pointer handle: arithmetic goes through its address.
    const srcAddress = mem.addr(src);
    for (let z = 0; z < d; z++) {
      for (let y = 0; y < h; y++) {
        mem.copy(stage.contents + at + (z * h + y) * rowBytes, srcAddress + srcOffset + z * rows * srcRow + y * srcRow, rowBytes);
      }
    }
    const mark = vkMark();
    const region = vkTemp(56);
    mem.writeUsize(region, 0, at);
    const origin = destination.origin === undefined ? null : destination.origin;
    mem.writeU32(region, 16, tex.aspect);
    mem.writeU32(region, 20, destination.mipLevel === undefined ? 0 : destination.mipLevel);
    const z0 = origin !== null && origin.z !== undefined ? origin.z : 0;
    if (tex.dimension === "3d") {
      mem.writeU32(region, 28, 1);
      mem.writeI32(region, 40, z0);
      mem.writeU32(region, 52, d);
    } else {
      mem.writeU32(region, 24, z0);
      mem.writeU32(region, 28, d);
      mem.writeU32(region, 52, 1);
    }
    mem.writeI32(region, 32, origin !== null && origin.x !== undefined ? origin.x : 0);
    mem.writeI32(region, 36, origin !== null && origin.y !== undefined ? origin.y : 0);
    mem.writeU32(region, 44, w);
    mem.writeU32(region, 48, h);
    const resting = tex.layout === VK_LAYOUT_UNDEFINED ? tex.home : tex.layout;
    tex.useLayout(cb, VK_LAYOUT_TRANSFER_DST);
    vkCmdCopyBufferToImage(cb, stage.handle, tex.image, VK_LAYOUT_TRANSFER_DST, 1, region);
    tex.useLayout(cb, resting);
    vkRelease(mark);
  }

  onSubmittedWorkDone(): Promise<void> {
    this.settle();
    return Promise.resolve();
  }
}

function samePass(a: RenderPassSpec, b: RenderPassSpec): boolean {
  if (a.formats.length !== b.formats.length) return false;
  for (let i = 0; i < a.formats.length; i++) {
    if (a.formats[i] !== b.formats[i] || a.loadOps[i] !== b.loadOps[i] || a.storeOps[i] !== b.storeOps[i] || a.initial[i] !== b.initial[i] || a.final[i] !== b.final[i]) return false;
  }
  return true;
}

// ---- device --------------------------------------------------------------------------------------------------------------

export class VulkanDevice {
  static shared: VulkanDevice | null = null;
  label: string;
  instance: number;
  physical: number;
  handle: number;
  queue: VulkanQueue;
  queueFamily: number;
  commandPool: number;
  completedCommand: VulkanCompletedCommandSlot;
  commandReuses: number;
  commandAllocations: number;
  fence: number;
  descriptorPool: number;
  pipelines: VulkanPipelineCache;
  // The stages translated before the program was built, each one made once: many pipelines share a stage. They live as long as the device.
  readyStages: VkCompiledStage[] = [];
  memoryTypeFlags: number[];
  name: string;
  destroyed: boolean;
  hasSurfaceSupport: boolean;
  // The images of a swapchain get their memory when they are first acquired: the ones the window never hands out cost nothing.
  lateImages: boolean;
  renderPassSpecs: RenderPassSpec[];
  renderPassHandles: number[];

  constructor(instance: number, physical: number, name: string, hasSurfaceSupport: boolean, surfaceMaintenance: boolean) {
    this.label = "";
    this.instance = instance;
    this.physical = physical;
    this.name = name;
    this.destroyed = false;
    this.hasSurfaceSupport = hasSurfaceSupport;
    this.lateImages = false;
    this.renderPassSpecs = [];
    this.renderPassHandles = [];
    this.memoryTypeFlags = [];
    this.handle = 0;
    this.queueFamily = 0;
    this.commandPool = 0;
    this.completedCommand = new VulkanCompletedCommandSlot();
    this.commandReuses = 0;
    this.commandAllocations = 0;
    this.fence = 0;
    this.descriptorPool = 0;

    const mark = vkMark();
    // memory types
    const props = vkTemp(520);
    vkGetPhysicalDeviceMemoryProperties(physical, props);
    const typeCount = mem.readU32(props, 0);
    for (let i = 0; i < typeCount; i++) this.memoryTypeFlags.push(mem.readU32(props, 4 + i * 8));
    // queue family with graphics
    const count = vkTemp(16);
    vkGetPhysicalDeviceQueueFamilyProperties(physical, count, 0);
    const families = mem.readU32(count, 0);
    const famBuf = vkTemp(families * 24 + 24);
    vkGetPhysicalDeviceQueueFamilyProperties(physical, count, famBuf);
    let family = -1;
    for (let i = 0; i < families; i++) if (family < 0 && (mem.readU32(famBuf, i * 24) & 1) !== 0) family = i;
    check(family >= 0, "the Vulkan device has no graphics queue family");
    this.queueFamily = family;
    // device extensions
    mem.writeU32(count, 0, 0);
    vkEnumerateDeviceExtensionProperties(physical, 0, count, 0);
    const extCount = mem.readU32(count, 0);
    const extBuf = vkTemp(extCount * 260 + 16);
    mem.writeU32(count, 0, extCount);
    vkEnumerateDeviceExtensionProperties(physical, 0, count, extBuf);
    let swapchain = false;
    let maintenance1 = false;
    let lateImages = false;
    for (let i = 0; i < extCount; i++) {
      const extName = vkReadString(extBuf, i * 260, 256);
      if (extName === "VK_KHR_swapchain") swapchain = true;
      if (extName === "VK_KHR_maintenance1") maintenance1 = true;
      if (extName === "VK_EXT_swapchain_maintenance1") lateImages = surfaceMaintenance;
    }
    // Viewports with a negative height (how WebGPU's clip space is kept) are core in Vulkan 1.1; below that they
    // need VK_KHR_maintenance1.
    const properties = vkTemp(1024);
    vkGetPhysicalDeviceProperties(physical, properties);
    const needsMaintenance1 = mem.readU32(properties, 0) < 4198400;
    check(!needsMaintenance1 || maintenance1, "this Vulkan device is older than 1.1 and lacks VK_KHR_maintenance1");
    // create the device
    const priority = vkTemp(8);
    mem.writeF32(priority, 0, 1);
    const queueInfo = vkTemp(40);
    mem.writeU32(queueInfo, 0, VK_STYPE_DEVICE_QUEUE_CREATE_INFO);
    mem.writeU32(queueInfo, 20, family);
    mem.writeU32(queueInfo, 24, 1);
    mem.writeUsize(queueInfo, 32, priority);
    const names = vkTemp(24);
    let enabled = 0;
    if (swapchain && hasSurfaceSupport) {
      mem.writeUsize(names, enabled * 8, vkTempString("VK_KHR_swapchain"));
      enabled++;
    }
    if (needsMaintenance1) {
      mem.writeUsize(names, enabled * 8, vkTempString("VK_KHR_maintenance1"));
      enabled++;
    }
    const info = vkTemp(72);
    mem.writeU32(info, 0, VK_STYPE_DEVICE_CREATE_INFO);
    if (lateImages && swapchain && hasSurfaceSupport) {
      mem.writeUsize(names, enabled * 8, vkTempString("VK_EXT_swapchain_maintenance1"));
      enabled++;
      const feature = vkTemp(24);
      mem.writeU32(feature, 0, VK_STYPE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT);
      mem.writeU32(feature, 16, 1);
      mem.writeUsize(info, 8, feature);
      this.lateImages = true;
    }
    mem.writeU32(info, 20, 1);
    mem.writeUsize(info, 24, queueInfo);
    if (enabled > 0) {
      mem.writeU32(info, 48, enabled);
      mem.writeUsize(info, 56, names);
    }
    const out = vkTemp(16);
    vkCheck(vkCreateDevice(physical, info, 0, out), "vkCreateDevice");
    this.handle = readHandle(out);
    this.pipelines = new VulkanPipelineCache(this.handle);
    vkGetDeviceQueue(this.handle, family, 0, out);
    this.queue = new VulkanQueue(this, readHandle(out));

    // command pool (resettable buffers), fence, descriptor pool
    const poolInfo = vkTemp(24);
    mem.writeU32(poolInfo, 0, VK_STYPE_COMMAND_POOL_CREATE_INFO);
    mem.writeU32(poolInfo, 16, 2);
    mem.writeU32(poolInfo, 20, family);
    vkCheck(vkCreateCommandPool(this.handle, poolInfo, 0, out), "vkCreateCommandPool");
    this.commandPool = readHandle(out);
    const fenceInfo = vkTemp(24);
    mem.writeU32(fenceInfo, 0, VK_STYPE_FENCE_CREATE_INFO);
    vkCheck(vkCreateFence(this.handle, fenceInfo, 0, out), "vkCreateFence");
    this.fence = readHandle(out);
    const sizes = vkTemp(32);
    mem.writeU32(sizes, 0, 6);
    mem.writeU32(sizes, 4, 4096);
    mem.writeU32(sizes, 8, 2);
    mem.writeU32(sizes, 12, 4096);
    mem.writeU32(sizes, 16, 0);
    mem.writeU32(sizes, 20, 4096);
    // VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER_DYNAMIC has a separate quota from uniform buffers.
    mem.writeU32(sizes, 24, 8);
    mem.writeU32(sizes, 28, 4096);
    const dp = vkTemp(40);
    mem.writeU32(dp, 0, VK_STYPE_DESCRIPTOR_POOL_CREATE_INFO);
    mem.writeU32(dp, 20, 4096);
    mem.writeU32(dp, 24, 4);
    mem.writeUsize(dp, 32, sizes);
    vkCheck(vkCreateDescriptorPool(this.handle, dp, 0, out), "vkCreateDescriptorPool");
    this.descriptorPool = readHandle(out);
    vkRelease(mark);
    VulkanDevice.shared = this;
  }

  // Index of a memory type allowed by `typeBits` with all `required` property bits, or -1.
  findMemoryType(typeBits: number, required: number): number {
    for (let i = 0; i < this.memoryTypeFlags.length; i++) {
      if ((typeBits & (1 << i)) !== 0 && (this.memoryTypeFlags[i]! & required) === required) return i;
    }
    return -1;
  }

  // The pool has RESET_COMMAND_BUFFER_BIT. Beginning a completed primary
  // implicitly resets that buffer alone.
  beginCommandBuffer(forEncoder: boolean): number {
    const mark = vkMark();
    let cb = forEncoder ? this.completedCommand.take() : 0;
    if (cb === 0) {
      const info = vkTemp(32);
      mem.writeU32(info, 0, VK_STYPE_COMMAND_BUFFER_ALLOCATE_INFO);
      mem.writeUsize(info, 16, this.commandPool);
      mem.writeU32(info, 24, 0);
      mem.writeU32(info, 28, 1);
      const out = vkTemp(16);
      vkCheck(vkAllocateCommandBuffers(this.handle, info, out), "vkAllocateCommandBuffers");
      cb = readHandle(out);
      if (forEncoder) this.commandAllocations++;
    } else {
      this.commandReuses++;
    }
    const begin = vkTemp(32);
    mem.writeU32(begin, 0, VK_STYPE_COMMAND_BUFFER_BEGIN_INFO);
    mem.writeU32(begin, 16, 1);
    const result = vkBeginCommandBuffer(cb, begin);
    vkRelease(mark);
    if (result !== 0) this.freeCommandBuffer(cb);
    vkCheck(result, "vkBeginCommandBuffer");
    return cb;
  }

  freeCommandBuffer(cb: number): void {
    const mark = vkMark();
    const p = vkTemp(8);
    mem.writeUsize(p, 0, cb);
    vkFreeCommandBuffers(this.handle, this.commandPool, 1, p);
    vkRelease(mark);
  }

  memoryBarrier(cb: number): void {
    const mark = vkMark();
    const b = vkTemp(24);
    mem.writeU32(b, 0, 46);
    mem.writeU32(b, 16, MEMORY_RW);
    mem.writeU32(b, 20, MEMORY_RW);
    vkCmdPipelineBarrier(cb, ALL_COMMANDS, ALL_COMMANDS, 0, 1, b, 0, 0, 0, 0);
    vkRelease(mark);
  }

  // A new image holds undefined bytes; WebGPU promises zeros. Clears it and parks it in its resting layout.
  zeroImage(tex: VulkanTexture): void {
    const cb = this.queue.uploadList();
    if (tex.aspect === 1) {
      recordImageBarrier(cb, tex.image, tex.aspect, tex.mipLevelCount, tex.layerCount(), VK_LAYOUT_UNDEFINED, VK_LAYOUT_TRANSFER_DST);
      const mark = vkMark();
      const color = vkTemp(16);
      const range = vkTemp(20);
      mem.writeU32(range, 0, 1);
      mem.writeU32(range, 8, tex.mipLevelCount);
      mem.writeU32(range, 16, tex.layerCount());
      vkCmdClearColorImage(cb, tex.image, VK_LAYOUT_TRANSFER_DST, color, 1, range);
      vkRelease(mark);
      recordImageBarrier(cb, tex.image, tex.aspect, tex.mipLevelCount, tex.layerCount(), VK_LAYOUT_TRANSFER_DST, tex.home);
    } else {
      recordImageBarrier(cb, tex.image, tex.aspect, tex.mipLevelCount, tex.layerCount(), VK_LAYOUT_UNDEFINED, tex.home);
    }
    tex.layout = tex.home;
  }

  // ---- render passes ----

  renderPassFor(spec: RenderPassSpec): number {
    for (let i = 0; i < this.renderPassSpecs.length; i++) if (samePass(this.renderPassSpecs[i]!, spec)) return this.renderPassHandles[i]!;
    const mark = vkMark();
    const n = spec.formats.length;
    const attachments = vkTemp(n * 36 + 36);
    const refs = vkTemp(n * 8 + 8);
    for (let i = 0; i < n; i++) {
      const o = i * 36;
      mem.writeU32(attachments, o + 4, spec.formats[i]!);
      mem.writeU32(attachments, o + 8, 1);
      mem.writeU32(attachments, o + 12, spec.loadOps[i]!);
      mem.writeU32(attachments, o + 16, spec.storeOps[i]!);
      mem.writeU32(attachments, o + 20, 2);
      mem.writeU32(attachments, o + 24, 1);
      mem.writeU32(attachments, o + 28, spec.initial[i]!);
      mem.writeU32(attachments, o + 32, spec.final[i]!);
      mem.writeU32(refs, i * 8, i);
      mem.writeU32(refs, i * 8 + 4, VK_LAYOUT_COLOR_ATTACHMENT);
    }
    const subpass = vkTemp(72);
    mem.writeU32(subpass, 4, 0);
    mem.writeU32(subpass, 24, n);
    mem.writeUsize(subpass, 32, refs);
    const deps = vkTemp(56);
    // external -> subpass, subpass -> external, everything ordered against everything
    mem.writeU32(deps, 0, 0xffffffff);
    mem.writeU32(deps, 4, 0);
    mem.writeU32(deps, 8, ALL_COMMANDS);
    mem.writeU32(deps, 12, ALL_COMMANDS);
    mem.writeU32(deps, 16, MEMORY_RW);
    mem.writeU32(deps, 20, MEMORY_RW);
    mem.writeU32(deps, 28, 0);
    mem.writeU32(deps, 32, 0xffffffff);
    mem.writeU32(deps, 36, ALL_COMMANDS);
    mem.writeU32(deps, 40, ALL_COMMANDS);
    mem.writeU32(deps, 44, MEMORY_RW);
    mem.writeU32(deps, 48, MEMORY_RW);
    const info = vkTemp(64);
    mem.writeU32(info, 0, VK_STYPE_RENDER_PASS_CREATE_INFO);
    mem.writeU32(info, 20, n);
    mem.writeUsize(info, 24, attachments);
    mem.writeU32(info, 32, 1);
    mem.writeUsize(info, 40, subpass);
    mem.writeU32(info, 48, 2);
    mem.writeUsize(info, 56, deps);
    const out = vkTemp(16);
    vkCheck(vkCreateRenderPass(this.handle, info, 0, out), "vkCreateRenderPass");
    const handle = readHandle(out);
    vkRelease(mark);
    this.renderPassSpecs.push(spec);
    this.renderPassHandles.push(handle);
    return handle;
  }

  // A pass that is compatible with any pass over the same formats (what pipelines are built against).
  compatibleRenderPass(formats: number[]): number {
    const spec: RenderPassSpec = { formats: formats, loadOps: [], storeOps: [], initial: [], final: [] };
    for (let i = 0; i < formats.length; i++) {
      spec.loadOps.push(0);
      spec.storeOps.push(0);
      spec.initial.push(VK_LAYOUT_COLOR_ATTACHMENT);
      spec.final.push(VK_LAYOUT_COLOR_ATTACHMENT);
    }
    return this.renderPassFor(spec);
  }

  // ---- API ----

  createBuffer(descriptor: GPUBufferDescriptor): VulkanBuffer {
    return new VulkanBuffer(this, descriptor);
  }

  createTexture(descriptor: GPUTextureDescriptor): VulkanTexture {
    return new VulkanTexture(this, descriptor, 0);
  }

  createSampler(descriptor?: GPUSamplerDescriptor): VulkanSampler {
    return new VulkanSampler(this, descriptor);
  }

  createShaderModule(descriptor: GPUShaderModuleDescriptor): VulkanShaderModule {
    return new VulkanShaderModule(descriptor);
  }

  createBindGroupLayout(descriptor: GPUBindGroupLayoutDescriptor): VulkanBindGroupLayout {
    return new VulkanBindGroupLayout(this, descriptor);
  }

  createPipelineLayout(descriptor: GPUPipelineLayoutDescriptor): VulkanPipelineLayout {
    const layouts: VulkanBindGroupLayout[] = [];
    for (let i = 0; i < descriptor.bindGroupLayouts.length; i++) layouts.push(bindGroupLayoutOf(descriptor.bindGroupLayouts[i]!));
    return new VulkanPipelineLayout(this, layouts, descriptor.label === undefined ? "" : descriptor.label);
  }

  createBindGroup(descriptor: GPUBindGroupDescriptor): VulkanBindGroup {
    return new VulkanBindGroup(this, descriptor);
  }

  createRenderPipeline(descriptor: GPURenderPipelineDescriptor): VulkanRenderPipeline {
    return new VulkanRenderPipeline(this, descriptor);
  }

  createCommandEncoder(descriptor?: GPUObjectDescriptorBase): VulkanCommandEncoder {
    return new VulkanCommandEncoder(this, descriptor);
  }

  // A presentation surface over an ANativeWindow.
  createSurface(nativeWindow: number): VulkanSurface {
    return new VulkanSurface(this, nativeWindow);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.queue.settle();
    this.queue.dropStages();
    const spare = this.completedCommand.take();
    if (spare !== 0) this.freeCommandBuffer(spare);
  }
}

// ---- surface ------------------------------------------------------------------------------------------------------------

// A swapchain over an Android window. `getCurrentTexture()` acquires the next image;
// submitting a command buffer that rendered into it presents it.
export class VulkanSurface {
  device: VulkanDevice;
  window: number;
  surface: number;
  swapchain: number;
  format: GPUTextureFormat;
  width: number;
  height: number;
  usage: number;
  configured: boolean;
  // Microseconds the last vkAcquireNextImageKHR took (it blocks until a swapchain image is free).
  lastAcquireMicros: number;
  framebufferHits: number;
  framebuffersRetained: number;
  framebuffersReleased: number;
  // What the surface reported when the swapchain was last created, and what was chosen (for diagnostics).
  capsExtentW: number;
  capsExtentH: number;
  capsTransform: number;
  chosenTransform: number;
  actualWidth: number;
  actualHeight: number;
  textures: VulkanTexture[];
  acquisition: VulkanAcquireSlots;
  renderDoneSemaphore: number;
  needsRecreate: boolean;
  alphaMode: GPUCanvasAlphaMode = "opaque";

  constructor(device: VulkanDevice, window: number) {
    this.device = device;
    this.window = window;
    this.surface = 0;
    this.swapchain = 0;
    this.format = "rgba8unorm";
    this.width = 0;
    this.height = 0;
    this.usage = 0x10;
    this.configured = false;
    this.lastAcquireMicros = 0;
    this.framebufferHits = 0;
    this.framebuffersRetained = 0;
    this.framebuffersReleased = 0;
    this.capsExtentW = 0;
    this.capsExtentH = 0;
    this.capsTransform = 0;
    this.chosenTransform = 0;
    this.actualWidth = 0;
    this.actualHeight = 0;
    this.textures = [];
    this.acquisition = new VulkanAcquireSlots();
    this.renderDoneSemaphore = 0;
    this.needsRecreate = false;
  }

  configure(format: GPUTextureFormat, width: number, height: number, usage: number, alphaMode: GPUCanvasAlphaMode = "opaque"): void {
    check(this.acquisition.image < 0, "cannot reconfigure an acquired image");
    check(width > 0 && height > 0, "surface size must be greater than 0");
    check(this.device.hasSurfaceSupport, "this Vulkan device cannot present (no VK_KHR_swapchain)");
    this.format = format;
    this.width = width;
    this.height = height;
    this.usage = usage;
    this.alphaMode = alphaMode;
    const dev = this.device;
    const mark = vkMark();
    const out = vkTemp(16);
    if (this.surface === 0) {
      const info = vkTemp(32);
      mem.writeU32(info, 0, VK_STYPE_ANDROID_SURFACE_CREATE_INFO_KHR);
      mem.writeUsize(info, 24, this.window);
      vkCheck(vkCreateAndroidSurfaceKHR(dev.instance, info, 0, out), "vkCreateAndroidSurfaceKHR");
      this.surface = readHandle(out);
      const supported = vkTemp(16);
      vkCheck(vkGetPhysicalDeviceSurfaceSupportKHR(dev.physical, dev.queueFamily, this.surface, supported), "vkGetPhysicalDeviceSurfaceSupportKHR");
      check(mem.readU32(supported, 0) !== 0, "the graphics queue family cannot present to this surface");
      const semInfo = vkTemp(24);
      mem.writeU32(semInfo, 0, VK_STYPE_SEMAPHORE_CREATE_INFO);
      vkCheck(vkCreateSemaphore(dev.handle, semInfo, 0, out), "vkCreateSemaphore");
      this.acquisition.next = readHandle(out);
      vkCheck(vkCreateSemaphore(dev.handle, semInfo, 0, out), "vkCreateSemaphore");
      this.acquisition.spare = readHandle(out);
      vkCheck(vkCreateSemaphore(dev.handle, semInfo, 0, out), "vkCreateSemaphore");
      this.renderDoneSemaphore = readHandle(out);
    }
    vkRelease(mark);
    this.createSwapchain(true);
    this.configured = true;
  }

  // `fromConfigure`: the caller just gave the size of the window (a resize or a rotation), which is then the one
  // to trust within the supported bounds; a recreation after OUT_OF_DATE has no newer word than the surface.
  createSwapchain(fromConfigure: boolean): void {
    const dev = this.device;
    // The old swapchain's images may still be in flight.
    dev.queue.completePending();
    const mark = vkMark();
    const out = vkTemp(16);
    const caps = vkTemp(64);
    vkCheck(vkGetPhysicalDeviceSurfaceCapabilitiesKHR(dev.physical, this.surface, caps), "vkGetPhysicalDeviceSurfaceCapabilitiesKHR");
    const minImages = mem.readU32(caps, 0);
    const maxImages = mem.readU32(caps, 4);
    let count = minImages + 1;
    if (maxImages > 0 && count > maxImages) count = maxImages;
    let extentW = mem.readU32(caps, 8);
    let extentH = mem.readU32(caps, 12);
    if (extentW === 0xffffffff || extentH === 0xffffffff) {
      extentW = this.width;
      extentH = this.height;
    }
    const supportedTransforms = mem.readU32(caps, 36);
    const currentTransform = mem.readU32(caps, 40);
    this.capsExtentW = extentW;
    this.capsExtentH = extentH;
    this.capsTransform = currentTransform;
    // The content is drawn upright, so ask for the identity transform and let the compositor rotate when the
    // display is rotated. The swapchain image then has the size of the WINDOW as the app sees it. Android reports
    // that size in `currentExtent` whatever `currentTransform` is (measured on an API 36 emulator turned a quarter:
    // transform ROTATE_270, extent 2424x1080 for a 2424x1080 window); a driver that reported the display's
    // orientation instead would hand over the swapped pair, which the requested size tells apart.
    let transform = currentTransform;
    if (currentTransform !== 1 && (supportedTransforms & 1) !== 0) transform = 1;
    // Android may still report the previous consumer size on surfaceChanged.
    // Keep the viewport and image in the same coordinates on explicit resize.
    if (useConfiguredExtent(
      fromConfigure, transform, this.width, this.height, extentW, extentH,
      mem.readU32(caps, 16), mem.readU32(caps, 20), mem.readU32(caps, 24), mem.readU32(caps, 28),
    )) {
      extentW = this.width;
      extentH = this.height;
    }
    this.chosenTransform = transform;
    const alphaMask = mem.readU32(caps, 44);
    // Opaque, multiplied by the alpha, not multiplied, or as the window says it is.
    const through = this.alphaMode === "premultiplied";
    const compositeAlpha = through ? ((alphaMask & 2) !== 0 ? 2 : 8) : (alphaMask & 1) !== 0 ? 1 : (alphaMask & 2) !== 0 ? 2 : (alphaMask & 4) !== 0 ? 4 : 8;
    // The requested format must be one the surface offers.
    const wanted = vkFormat(this.format);
    const nFormats = vkTemp(16);
    vkGetPhysicalDeviceSurfaceFormatsKHR(dev.physical, this.surface, nFormats, 0);
    const formatCount = mem.readU32(nFormats, 0);
    const formats = vkTemp(formatCount * 8 + 8);
    vkGetPhysicalDeviceSurfaceFormatsKHR(dev.physical, this.surface, nFormats, formats);
    let colorSpace = 0;
    let found = false;
    for (let i = 0; i < formatCount; i++) {
      if (mem.readU32(formats, i * 8) === wanted) {
        found = true;
        colorSpace = mem.readU32(formats, i * 8 + 4);
      }
    }
    check(found, "the surface does not offer the format '" + this.format + "'");
    const info = vkTemp(104);
    mem.writeU32(info, 0, VK_STYPE_SWAPCHAIN_CREATE_INFO_KHR);
    // Android asks for as many images as its queue could ever hold (7 on a 120 Hz phone) and would allocate them all here.
    if (dev.lateImages) mem.writeU32(info, 16, VK_SWAPCHAIN_CREATE_DEFERRED_MEMORY_ALLOCATION);
    mem.writeUsize(info, 24, this.surface);
    mem.writeU32(info, 32, count);
    mem.writeU32(info, 36, wanted);
    mem.writeU32(info, 40, colorSpace);
    mem.writeU32(info, 44, extentW);
    mem.writeU32(info, 48, extentH);
    mem.writeU32(info, 52, 1);
    // COLOR_ATTACHMENT, plus TRANSFER_SRC when the caller wants to read it back
    mem.writeU32(info, 56, 0x10 | ((this.usage & 1) !== 0 ? 1 : 0));
    mem.writeU32(info, 80, transform);
    mem.writeU32(info, 84, compositeAlpha);
    mem.writeU32(info, 88, 2);
    mem.writeU32(info, 92, 1);
    mem.writeUsize(info, 96, this.swapchain);
    vkCheck(vkCreateSwapchainKHR(dev.handle, info, 0, out), "vkCreateSwapchainKHR");
    const old = this.swapchain;
    this.swapchain = readHandle(out);
    this.releaseImageViews();
    if (old !== 0) vkDestroySwapchainKHR(dev.handle, old, 0);
    const nImages = vkTemp(16);
    vkGetSwapchainImagesKHR(dev.handle, this.swapchain, nImages, 0);
    const imageCount = mem.readU32(nImages, 0);
    const images = vkTemp(imageCount * 8 + 8);
    vkGetSwapchainImagesKHR(dev.handle, this.swapchain, nImages, images);
    this.actualWidth = extentW;
    this.actualHeight = extentH;
    for (let i = 0; i < imageCount; i++) {
      const t = new VulkanTexture(dev, { size: { width: extentW, height: extentH }, format: this.format, usage: 0x10 | (this.usage & 1) }, readHandle(images + i * 8));
      t.swapchainIndex = i;
      t.imageFramebuffer = new VulkanImageFramebuffer();
      t.surface = this;
      t.home = VK_LAYOUT_PRESENT_SRC;
      this.textures.push(t);
    }
    this.needsRecreate = false;
    vkRelease(mark);
  }

  // Both callers have completed pending submissions. Release dependencies
  // in order: framebuffer, default view, then the caller retires the swapchain.
  releaseImageViews(): void {
    for (let i = 0; i < this.textures.length; i++) {
      const texture = this.textures[i];
      if (texture === undefined) continue;
      const cache = texture.imageFramebuffer;
      texture.imageFramebuffer = null;
      if (cache !== null) {
        const handle = cache.take();
        if (handle !== 0) {
          vkDestroyFramebuffer(this.device.handle, handle, 0);
          this.framebuffersReleased++;
        }
      }
      texture.releaseViews();
      const view = texture.cachedView;
      texture.cachedView = null;
      if (view !== null) vkDestroyImageView(this.device.handle, view.handle, 0);
    }
    this.textures = [];
  }

  // Releases the swapchain, the surface and the semaphores (the window itself stays with its owner).
  destroy(): void {
    const dev = this.device;
    if (this.surface === 0 && this.swapchain === 0) return;
    dev.queue.completePending();
    vkDeviceWaitIdle(dev.handle);
    this.releaseImageViews();
    if (this.swapchain !== 0) vkDestroySwapchainKHR(dev.handle, this.swapchain, 0);
    if (this.acquisition.spare !== 0) vkDestroySemaphore(dev.handle, this.acquisition.spare, 0);
    if (this.acquisition.next !== 0) vkDestroySemaphore(dev.handle, this.acquisition.next, 0);
    if (this.renderDoneSemaphore !== 0) vkDestroySemaphore(dev.handle, this.renderDoneSemaphore, 0);
    if (this.surface !== 0) vkDestroySurfaceKHR(dev.instance, this.surface, 0);
    this.swapchain = 0;
    this.acquisition = new VulkanAcquireSlots();
    this.renderDoneSemaphore = 0;
    this.surface = 0;
    this.configured = false;
  }

  getCurrentTexture(): VulkanTexture {
    this.device.queue.completePending();
    return this.acquireForEncoding();
  }

  // Recording commands only references handles. Mapped writes, destruction
  // and submission still retire pending work before touching shared storage.
  acquireForEncoding(): VulkanTexture {
    check(this.configured, "the surface is not configured");
    const dev = this.device;
    const image = this.acquisition.image;
    if (image >= 0) {
      const acquired = this.textures[image];
      if (acquired === undefined) throw gpuError("missing acquired texture");
      return acquired;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.needsRecreate) this.createSwapchain(false);
      const mark = vkMark();
      const index = vkTemp(16);
      const acquireStart = vkNowMicros();
      const result = vkAcquireNextImageKHR(dev.handle, this.swapchain, TIMEOUT_NS, this.acquisition.next, 0, index);
      this.lastAcquireMicros = vkNowMicros() - acquireStart;
      if (result === VK_ERROR_OUT_OF_DATE_KHR) {
        vkRelease(mark);
        this.needsRecreate = true;
        continue;
      }
      if (result !== 0 && result !== 1000001003) {
        vkRelease(mark);
        throw gpuError("vkAcquireNextImageKHR failed (VkResult " + result + ")");
      }
      const acquiredIndex = mem.readU32(index, 0);
      vkRelease(mark);
      check(this.acquisition.reserve(acquiredIndex), "image already acquired");
      const t = this.textures[acquiredIndex];
      if (t === undefined) throw gpuError("missing swapchain texture");
      t.layout = VK_LAYOUT_UNDEFINED;
      return t;
    }
    throw gpuError("the surface could not be acquired");
  }

  // Called after the queue accepted the wait, before GPU completion.
  present(queue: VulkanQueue): void {
    const mark = vkMark();
    const wait = vkTemp(8);
    mem.writeUsize(wait, 0, this.renderDoneSemaphore);
    const chains = vkTemp(8);
    mem.writeUsize(chains, 0, this.swapchain);
    const indices = vkTemp(8);
    mem.writeU32(indices, 0, this.acquisition.image);
    check(this.acquisition.submitWait(), "missing acquired image");
    const info = vkTemp(64);
    mem.writeU32(info, 0, VK_STYPE_PRESENT_INFO_KHR);
    mem.writeU32(info, 16, 1);
    mem.writeUsize(info, 24, wait);
    mem.writeU32(info, 32, 1);
    mem.writeUsize(info, 40, chains);
    mem.writeUsize(info, 48, indices);
    const result = vkQueuePresentKHR(queue.handle, info);
    if (result === VK_ERROR_OUT_OF_DATE_KHR) this.needsRecreate = true;
    // SUBOPTIMAL is what every present answers while the display is rotated and the swapchain asks for the identity
    // transform on purpose (the compositor rotates): recreating then would rebuild the swapchain on every frame.
    else if (result === 1000001003) {
      if (this.chosenTransform === this.capsTransform) this.needsRecreate = true;
    }
    // A lost surface (the window went away) is not a bug of the frame: the host will hand over a new window.
    else if (result === -1000000000) throw gpuError("the surface was lost");
    else vkCheck(result, "vkQueuePresentKHR");
    vkRelease(mark);
  }
}

// ---- adapter --------------------------------------------------------------------------------------------------------------

export class VulkanAdapter {
  name: string;

  constructor(name: string) {
    this.name = name;
  }

  async requestDevice(): Promise<VulkanDevice> {
    const device = createVulkanDeviceSync();
    check(device !== null, "no Vulkan device is available");
    return device as VulkanDevice;
  }
}

// Creates the instance (with the surface extensions when the loader has them) and picks the
// best physical device. Returns null when there is no Vulkan GPU.
export function createVulkanDeviceSync(): VulkanDevice | null {
  if (VulkanDevice.shared !== null) return VulkanDevice.shared;
  const mark = vkMark();
  const count = vkTemp(16);
  vkEnumerateInstanceExtensionProperties(0, count, 0);
  const extCount = mem.readU32(count, 0);
  const extBuf = vkTemp(extCount * 260 + 16);
  mem.writeU32(count, 0, extCount);
  vkEnumerateInstanceExtensionProperties(0, count, extBuf);
  let surfaceExt = false;
  let androidExt = false;
  let capabilities2 = false;
  let surfaceMaintenance = false;
  for (let i = 0; i < extCount; i++) {
    const n = vkReadString(extBuf, i * 260, 256);
    if (n === "VK_KHR_surface") surfaceExt = true;
    if (n === "VK_KHR_android_surface") androidExt = true;
    if (n === "VK_KHR_get_surface_capabilities2") capabilities2 = true;
    if (n === "VK_EXT_surface_maintenance1") surfaceMaintenance = true;
  }
  const withSurface = surfaceExt && androidExt;
  const app = vkTemp(48);
  mem.writeU32(app, 0, VK_STYPE_APPLICATION_INFO);
  mem.writeU32(app, 44, 4198400);
  const names = vkTemp(32);
  mem.writeUsize(names, 0, vkTempString("VK_KHR_surface"));
  mem.writeUsize(names, 8, vkTempString("VK_KHR_android_surface"));
  // Both are what VK_EXT_swapchain_maintenance1 of the device depends on.
  const maintained = withSurface && capabilities2 && surfaceMaintenance;
  if (maintained) {
    mem.writeUsize(names, 16, vkTempString("VK_KHR_get_surface_capabilities2"));
    mem.writeUsize(names, 24, vkTempString("VK_EXT_surface_maintenance1"));
  }
  const info = vkTemp(64);
  mem.writeU32(info, 0, VK_STYPE_INSTANCE_CREATE_INFO);
  mem.writeUsize(info, 24, app);
  if (withSurface) {
    mem.writeU32(info, 48, maintained ? 4 : 2);
    mem.writeUsize(info, 56, names);
  }
  const out = vkTemp(16);
  const created = vkCreateInstance(info, 0, out);
  if (created !== 0) {
    vkRelease(mark);
    return null;
  }
  const instance = readHandle(out);
  mem.writeU32(count, 0, 0);
  vkEnumeratePhysicalDevices(instance, count, 0);
  const deviceCount = mem.readU32(count, 0);
  if (deviceCount === 0) {
    vkRelease(mark);
    return null;
  }
  const devices = vkTemp(deviceCount * 8 + 8);
  mem.writeU32(count, 0, deviceCount);
  vkEnumeratePhysicalDevices(instance, count, devices);
  const props = vkTemp(1024);
  let best = -1;
  let bestRank = -1;
  let bestName = "";
  for (let i = 0; i < deviceCount; i++) {
    vkGetPhysicalDeviceProperties(readHandle(devices + i * 8), props);
    const type = mem.readU32(props, 16);
    // discrete 2, integrated 1, virtual 3, cpu 4, other 0
    const rank = type === 2 ? 4 : type === 1 ? 3 : type === 3 ? 2 : type === 4 ? 1 : 0;
    if (rank > bestRank) {
      bestRank = rank;
      best = i;
      bestName = vkReadString(props, 20, 256);
    }
  }
  const physical = readHandle(devices + best * 8);
  vkRelease(mark);
  return new VulkanDevice(instance, physical, bestName, withSurface, maintained);
}

export async function requestVulkanAdapter(): Promise<VulkanAdapter | null> {
  const device = createVulkanDeviceSync();
  if (device === null) return null;
  return new VulkanAdapter(device.name);
}
