// Vulkan bindings for the WebGPU backend, called from TS through native:ffi.
//
// Only functions the loader (libvulkan.so) exports are bound directly: Vulkan 1.0/1.1
// core and the surface/swapchain/Android-surface extensions. Everything else (1.3,
// dynamic rendering) is not used: the backend records classic render passes.
//
// Native memory for create-info structs comes from a bump arena over one mmap'd region
// (never malloc: bionic tags heap pointers on Android and the FFI wants plain addresses).
// Handles travel as plain numbers; a handle read back with `mem.readUsize` is passed to
// ptr-typed parameters as-is.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { library } from "native:link";
import { mem } from "native:mem";

library("vulkan");

const vkLib = foreign.lib("c");

export const vkMmap = vkLib.fn<(addr: ptr, len: usize, prot: i32, flags: i32, fd: i32, off: usize) => ptr>("mmap");
const vkClockGettime = vkLib.fn<(clock: i32, spec: ptr) => i32>("clock_gettime");
let vkClockPage = 0;

// Monotonic clock in microseconds, for the per-frame phase timings (a handful of calls per frame).
export function vkNowMicros(): number {
  if (vkClockPage === 0) vkClockPage = mem.addr(vkMmap(0, 4096, 3, 0x22, -1, 0));
  vkClockGettime(1, vkClockPage);
  return mem.readUsize(vkClockPage, 0) * 1000000 + Math.floor(mem.readUsize(vkClockPage, 8) / 1000);
}

// ---- instance and device ------------------------------------------------------------------

export const vkCreateInstance = vkLib.fn<(info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateInstance");
export const vkEnumeratePhysicalDevices = vkLib.fn<(instance: ptr, count: ptr, devices: ptr) => i32>("vkEnumeratePhysicalDevices");
export const vkGetPhysicalDeviceProperties = vkLib.fn<(device: ptr, out: ptr) => void>("vkGetPhysicalDeviceProperties");
export const vkGetPhysicalDeviceQueueFamilyProperties = vkLib.fn<(device: ptr, count: ptr, out: ptr) => void>("vkGetPhysicalDeviceQueueFamilyProperties");
export const vkGetPhysicalDeviceMemoryProperties = vkLib.fn<(device: ptr, out: ptr) => void>("vkGetPhysicalDeviceMemoryProperties");
export const vkEnumerateInstanceExtensionProperties = vkLib.fn<(layer: ptr, count: ptr, props: ptr) => i32>("vkEnumerateInstanceExtensionProperties");
export const vkEnumerateDeviceExtensionProperties = vkLib.fn<(device: ptr, layer: ptr, count: ptr, props: ptr) => i32>("vkEnumerateDeviceExtensionProperties");
export const vkCreateDevice = vkLib.fn<(physical: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateDevice");
export const vkGetDeviceQueue = vkLib.fn<(device: ptr, family: u32, index: u32, out: ptr) => void>("vkGetDeviceQueue");
export const vkDeviceWaitIdle = vkLib.fn<(device: ptr) => i32>("vkDeviceWaitIdle");

// ---- memory, buffers, images ----------------------------------------------------------------

export const vkAllocateMemory = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkAllocateMemory");
export const vkFreeMemory = vkLib.fn<(device: ptr, memory: ptr, alloc: ptr) => void>("vkFreeMemory");
export const vkMapMemory = vkLib.fn<(device: ptr, memory: ptr, offset: usize, size: usize, flags: u32, out: ptr) => i32>("vkMapMemory");
export const vkCreateBuffer = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateBuffer");
export const vkDestroyBuffer = vkLib.fn<(device: ptr, buffer: ptr, alloc: ptr) => void>("vkDestroyBuffer");
export const vkGetBufferMemoryRequirements = vkLib.fn<(device: ptr, buffer: ptr, out: ptr) => void>("vkGetBufferMemoryRequirements");
export const vkBindBufferMemory = vkLib.fn<(device: ptr, buffer: ptr, memory: ptr, offset: usize) => i32>("vkBindBufferMemory");
export const vkCreateImage = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateImage");
export const vkDestroyImage = vkLib.fn<(device: ptr, image: ptr, alloc: ptr) => void>("vkDestroyImage");
export const vkGetImageMemoryRequirements = vkLib.fn<(device: ptr, image: ptr, out: ptr) => void>("vkGetImageMemoryRequirements");
export const vkBindImageMemory = vkLib.fn<(device: ptr, image: ptr, memory: ptr, offset: usize) => i32>("vkBindImageMemory");
export const vkCreateImageView = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateImageView");
export const vkDestroyImageView = vkLib.fn<(device: ptr, view: ptr, alloc: ptr) => void>("vkDestroyImageView");
export const vkCreateSampler = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateSampler");

// ---- shaders, layouts, pipelines ----------------------------------------------------------------

export const vkCreateShaderModule = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateShaderModule");
export const vkCreateDescriptorSetLayout = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateDescriptorSetLayout");
export const vkCreatePipelineLayout = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreatePipelineLayout");
export const vkCreateDescriptorPool = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateDescriptorPool");
export const vkAllocateDescriptorSets = vkLib.fn<(device: ptr, info: ptr, out: ptr) => i32>("vkAllocateDescriptorSets");
export const vkUpdateDescriptorSets = vkLib.fn<(device: ptr, writeCount: u32, writes: ptr, copyCount: u32, copies: ptr) => void>("vkUpdateDescriptorSets");
export const vkCreatePipelineCache = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreatePipelineCache");
export const vkGetPipelineCacheData = vkLib.fn<(device: ptr, cache: ptr, size: ptr, out: ptr) => i32>("vkGetPipelineCacheData");
export const vkCreateGraphicsPipelines = vkLib.fn<(device: ptr, cache: ptr, count: u32, infos: ptr, alloc: ptr, out: ptr) => i32>("vkCreateGraphicsPipelines");
export const vkDestroyShaderModule = vkLib.fn<(device: ptr, module: ptr, alloc: ptr) => void>("vkDestroyShaderModule");
export const vkCreateRenderPass = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateRenderPass");
export const vkCreateFramebuffer = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateFramebuffer");
export const vkDestroyFramebuffer = vkLib.fn<(device: ptr, framebuffer: ptr, alloc: ptr) => void>("vkDestroyFramebuffer");

// ---- commands -------------------------------------------------------------------------------------

export const vkCreateCommandPool = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateCommandPool");
export const vkAllocateCommandBuffers = vkLib.fn<(device: ptr, info: ptr, out: ptr) => i32>("vkAllocateCommandBuffers");
export const vkFreeCommandBuffers = vkLib.fn<(device: ptr, pool: ptr, count: u32, buffers: ptr) => void>("vkFreeCommandBuffers");
export const vkBeginCommandBuffer = vkLib.fn<(cb: ptr, info: ptr) => i32>("vkBeginCommandBuffer");
export const vkEndCommandBuffer = vkLib.fn<(cb: ptr) => i32>("vkEndCommandBuffer");
export const vkCmdBeginRenderPass = vkLib.fn<(cb: ptr, info: ptr, contents: u32) => void>("vkCmdBeginRenderPass");
export const vkCmdEndRenderPass = vkLib.fn<(cb: ptr) => void>("vkCmdEndRenderPass");
export const vkCmdBindPipeline = vkLib.fn<(cb: ptr, point: u32, pipeline: ptr) => void>("vkCmdBindPipeline");
export const vkCmdBindDescriptorSets = vkLib.fn<(cb: ptr, point: u32, layout: ptr, first: u32, count: u32, sets: ptr, dynCount: u32, dyn: ptr) => void>("vkCmdBindDescriptorSets");
export const vkCmdBindVertexBuffers = vkLib.fn<(cb: ptr, first: u32, count: u32, buffers: ptr, offsets: ptr) => void>("vkCmdBindVertexBuffers");
export const vkCmdBindIndexBuffer = vkLib.fn<(cb: ptr, buffer: ptr, offset: usize, type: u32) => void>("vkCmdBindIndexBuffer");
export const vkCmdSetViewport = vkLib.fn<(cb: ptr, first: u32, count: u32, viewports: ptr) => void>("vkCmdSetViewport");
export const vkCmdSetScissor = vkLib.fn<(cb: ptr, first: u32, count: u32, scissors: ptr) => void>("vkCmdSetScissor");
export const vkCmdSetBlendConstants = vkLib.fn<(cb: ptr, constants: ptr) => void>("vkCmdSetBlendConstants");
export const vkCmdDraw = vkLib.fn<(cb: ptr, vertexCount: u32, instanceCount: u32, firstVertex: u32, firstInstance: u32) => void>("vkCmdDraw");
export const vkCmdDrawIndexed = vkLib.fn<(cb: ptr, indexCount: u32, instanceCount: u32, firstIndex: u32, vertexOffset: i32, firstInstance: u32) => void>("vkCmdDrawIndexed");
export const vkCmdCopyBuffer = vkLib.fn<(cb: ptr, src: ptr, dst: ptr, count: u32, regions: ptr) => void>("vkCmdCopyBuffer");
export const vkCmdCopyBufferToImage = vkLib.fn<(cb: ptr, src: ptr, dst: ptr, layout: u32, count: u32, regions: ptr) => void>("vkCmdCopyBufferToImage");
export const vkCmdCopyImageToBuffer = vkLib.fn<(cb: ptr, src: ptr, layout: u32, dst: ptr, count: u32, regions: ptr) => void>("vkCmdCopyImageToBuffer");
export const vkCmdPipelineBarrier = vkLib.fn<(cb: ptr, srcStage: u32, dstStage: u32, deps: u32, memCount: u32, mems: ptr, bufCount: u32, bufs: ptr, imgCount: u32, imgs: ptr) => void>("vkCmdPipelineBarrier");
export const vkCmdClearColorImage = vkLib.fn<(cb: ptr, image: ptr, layout: u32, color: ptr, rangeCount: u32, ranges: ptr) => void>("vkCmdClearColorImage");

// ---- synchronization ---------------------------------------------------------------------------------

export const vkCreateFence = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateFence");
export const vkResetFences = vkLib.fn<(device: ptr, count: u32, fences: ptr) => i32>("vkResetFences");
export const vkWaitForFences = vkLib.fn<(device: ptr, count: u32, fences: ptr, waitAll: u32, timeout: usize) => i32>("vkWaitForFences");
export const vkCreateSemaphore = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateSemaphore");
export const vkDestroySemaphore = vkLib.fn<(device: ptr, semaphore: ptr, alloc: ptr) => void>("vkDestroySemaphore");
export const vkQueueSubmit = vkLib.fn<(queue: ptr, count: u32, submits: ptr, fence: ptr) => i32>("vkQueueSubmit");

// ---- window system -------------------------------------------------------------------------------------

export const vkDestroySurfaceKHR = vkLib.fn<(instance: ptr, surface: ptr, alloc: ptr) => void>("vkDestroySurfaceKHR");
export const vkCreateAndroidSurfaceKHR = vkLib.fn<(instance: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateAndroidSurfaceKHR");
export const vkGetPhysicalDeviceSurfaceSupportKHR = vkLib.fn<(device: ptr, family: u32, surface: ptr, out: ptr) => i32>("vkGetPhysicalDeviceSurfaceSupportKHR");
export const vkGetPhysicalDeviceSurfaceCapabilitiesKHR = vkLib.fn<(device: ptr, surface: ptr, out: ptr) => i32>("vkGetPhysicalDeviceSurfaceCapabilitiesKHR");
export const vkGetPhysicalDeviceSurfaceFormatsKHR = vkLib.fn<(device: ptr, surface: ptr, count: ptr, out: ptr) => i32>("vkGetPhysicalDeviceSurfaceFormatsKHR");
export const vkCreateSwapchainKHR = vkLib.fn<(device: ptr, info: ptr, alloc: ptr, out: ptr) => i32>("vkCreateSwapchainKHR");
export const vkDestroySwapchainKHR = vkLib.fn<(device: ptr, swapchain: ptr, alloc: ptr) => void>("vkDestroySwapchainKHR");
export const vkGetSwapchainImagesKHR = vkLib.fn<(device: ptr, swapchain: ptr, count: ptr, out: ptr) => i32>("vkGetSwapchainImagesKHR");
export const vkAcquireNextImageKHR = vkLib.fn<(device: ptr, swapchain: ptr, timeout: usize, semaphore: ptr, fence: ptr, out: ptr) => i32>("vkAcquireNextImageKHR");
export const vkQueuePresentKHR = vkLib.fn<(queue: ptr, info: ptr) => i32>("vkQueuePresentKHR");

// ---- native memory ----------------------------------------------------------------------------------------

const ARENA_BYTES = 4194304;
let arenaBase: ptr = 0;
let arenaTop = 0;

function arenaStart(): void {
  if (arenaBase !== 0) return;
  // PROT_READ|PROT_WRITE = 3, MAP_PRIVATE|MAP_ANONYMOUS = 0x22 (Linux and Android)
  arenaBase = vkMmap(0, ARENA_BYTES, 3, 0x22, -1, 0);
}

// Address of `size` zeroed bytes aligned to 16; valid until the matching `vkRelease`.
export function vkTemp(size: number): usize {
  arenaStart();
  const start = (arenaTop + 15) & -16;
  arenaTop = start + size;
  if (arenaTop > ARENA_BYTES) throw new Error("WebGPU/Vulkan: scratch arena exhausted");
  const address = mem.addr(arenaBase) + start;
  mem.fill(address, 0, size);
  return address;
}

export function vkMark(): number {
  return arenaTop;
}

export function vkRelease(mark: number): void {
  arenaTop = mark;
}

// A NUL-terminated copy of `text` in the arena.
export function vkTempString(text: string): usize {
  const p = vkTemp(text.byteLength + 1);
  for (let i = 0; i < text.byteLength; i++) mem.writeU8(p, i, text.byteAt(i));
  return p;
}

export function vkReadString(p: ptr, offset: number, max: number): string {
  let s = "";
  for (let i = 0; i < max; i++) {
    const c = mem.readU8(p, offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

// ---- constants ----------------------------------------------------------------------------------------------

export const VK_SUCCESS = 0;
export const VK_NOT_READY = 1;
export const VK_SUBOPTIMAL_KHR = 1000001003;
export const VK_ERROR_OUT_OF_DATE_KHR = -1000001004;

export const VK_STYPE_APPLICATION_INFO = 0;
export const VK_STYPE_INSTANCE_CREATE_INFO = 1;
export const VK_STYPE_DEVICE_QUEUE_CREATE_INFO = 2;
export const VK_STYPE_DEVICE_CREATE_INFO = 3;
export const VK_STYPE_SUBMIT_INFO = 4;
export const VK_STYPE_MEMORY_ALLOCATE_INFO = 5;
export const VK_STYPE_FENCE_CREATE_INFO = 8;
export const VK_STYPE_SEMAPHORE_CREATE_INFO = 9;
export const VK_STYPE_BUFFER_CREATE_INFO = 12;
export const VK_STYPE_IMAGE_CREATE_INFO = 14;
export const VK_STYPE_IMAGE_VIEW_CREATE_INFO = 15;
export const VK_STYPE_SHADER_MODULE_CREATE_INFO = 16;
export const VK_STYPE_PIPELINE_SHADER_STAGE_CREATE_INFO = 18;
export const VK_STYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO = 19;
export const VK_STYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO = 20;
export const VK_STYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO = 22;
export const VK_STYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO = 23;
export const VK_STYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO = 24;
export const VK_STYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO = 26;
export const VK_STYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO = 27;
export const VK_STYPE_GRAPHICS_PIPELINE_CREATE_INFO = 28;
export const VK_STYPE_PIPELINE_LAYOUT_CREATE_INFO = 30;
export const VK_STYPE_SAMPLER_CREATE_INFO = 31;
export const VK_STYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO = 32;
export const VK_STYPE_DESCRIPTOR_POOL_CREATE_INFO = 33;
export const VK_STYPE_DESCRIPTOR_SET_ALLOCATE_INFO = 34;
export const VK_STYPE_WRITE_DESCRIPTOR_SET = 35;
export const VK_STYPE_FRAMEBUFFER_CREATE_INFO = 37;
export const VK_STYPE_RENDER_PASS_CREATE_INFO = 38;
export const VK_STYPE_COMMAND_POOL_CREATE_INFO = 39;
export const VK_STYPE_COMMAND_BUFFER_ALLOCATE_INFO = 40;
export const VK_STYPE_COMMAND_BUFFER_BEGIN_INFO = 42;
export const VK_STYPE_RENDER_PASS_BEGIN_INFO = 43;
export const VK_STYPE_IMAGE_MEMORY_BARRIER = 45;
export const VK_STYPE_SWAPCHAIN_CREATE_INFO_KHR = 1000001000;
export const VK_STYPE_PRESENT_INFO_KHR = 1000001001;
export const VK_STYPE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT = 1000275000;
export const VK_SWAPCHAIN_CREATE_DEFERRED_MEMORY_ALLOCATION = 8;
export const VK_STYPE_ANDROID_SURFACE_CREATE_INFO_KHR = 1000008000;

export const VK_LAYOUT_UNDEFINED = 0;
export const VK_LAYOUT_GENERAL = 1;
export const VK_LAYOUT_COLOR_ATTACHMENT = 2;
export const VK_LAYOUT_SHADER_READ_ONLY = 5;
export const VK_LAYOUT_TRANSFER_SRC = 6;
export const VK_LAYOUT_TRANSFER_DST = 7;
export const VK_LAYOUT_PRESENT_SRC = 1000001002;

// ---- WebGPU enums -> Vulkan ----------------------------------------------------------------------------------

export function vkFormat(format: string): number {
  switch (format) {
    case "r8unorm": return 9;
    case "r8uint": return 13;
    case "r8sint": return 14;
    case "rg8unorm": return 16;
    case "rgba8unorm": return 37;
    case "rgba8unorm-srgb": return 43;
    case "rgba8uint": return 41;
    case "rgba8sint": return 42;
    case "bgra8unorm": return 44;
    case "bgra8unorm-srgb": return 50;
    case "r16float": return 76;
    case "rg16float": return 83;
    case "rgba16float": return 97;
    case "r32uint": return 98;
    case "r32sint": return 99;
    case "r32float": return 100;
    case "rg32float": return 103;
    case "rgba32float": return 109;
    case "depth16unorm": return 124;
    case "depth32float": return 126;
    case "stencil8": return 127;
    case "depth32float-stencil8": return 130;
    default: return 0;
  }
}

export function vkVertexFormat(format: string): number {
  switch (format) {
    case "uint8x2": return 20;
    case "uint8x4": return 41;
    case "sint8x2": return 21;
    case "sint8x4": return 42;
    case "unorm8x2": return 15;
    case "unorm8x4": return 37;
    case "snorm8x2": return 16;
    case "snorm8x4": return 38;
    case "uint16x2": return 74;
    case "uint16x4": return 95;
    case "sint16x2": return 75;
    case "sint16x4": return 96;
    case "unorm16x2": return 70;
    case "unorm16x4": return 91;
    case "snorm16x2": return 71;
    case "snorm16x4": return 92;
    case "float16x2": return 83;
    case "float16x4": return 97;
    case "float32": return 100;
    case "float32x2": return 103;
    case "float32x3": return 106;
    case "float32x4": return 109;
    case "sint32": return 99;
    case "sint32x2": return 102;
    case "sint32x3": return 105;
    case "sint32x4": return 108;
    case "uint32": return 98;
    case "uint32x2": return 101;
    case "uint32x3": return 104;
    case "uint32x4": return 107;
    case "unorm8x4-bgra": return 44;
    default: return 0;
  }
}

export function vkBytesPerTexel(format: string): number {
  switch (format) {
    case "r8unorm":
    case "r8uint":
    case "r8sint":
    case "stencil8": return 1;
    case "r16float":
    case "rg8unorm":
    case "depth16unorm": return 2;
    case "r32uint":
    case "r32sint":
    case "r32float":
    case "rg16float":
    case "rgba8unorm":
    case "rgba8unorm-srgb":
    case "rgba8uint":
    case "rgba8sint":
    case "bgra8unorm":
    case "bgra8unorm-srgb":
    case "depth32float": return 4;
    case "rg32float":
    case "rgba16float": return 8;
    case "rgba32float": return 16;
    default: return 0;
  }
}

export function vkIsDepthFormat(format: string): boolean {
  return format === "depth16unorm" || format === "depth32float" || format === "depth32float-stencil8" || format === "stencil8";
}

export function vkBlendFactor(f: string): number {
  switch (f) {
    case "zero": return 0;
    case "one": return 1;
    case "src": return 2;
    case "one-minus-src": return 3;
    case "dst": return 4;
    case "one-minus-dst": return 5;
    case "src-alpha": return 6;
    case "one-minus-src-alpha": return 7;
    case "dst-alpha": return 8;
    case "one-minus-dst-alpha": return 9;
    case "constant": return 10;
    case "one-minus-constant": return 11;
    case "src-alpha-saturated": return 14;
    default: return 1;
  }
}

export function vkBlendOperation(op: string): number {
  switch (op) {
    case "subtract": return 1;
    case "reverse-subtract": return 2;
    case "min": return 3;
    case "max": return 4;
    default: return 0;
  }
}

export function vkTopology(topology: string): number {
  switch (topology) {
    case "point-list": return 0;
    case "line-list": return 1;
    case "line-strip": return 2;
    case "triangle-strip": return 4;
    default: return 3;
  }
}

export function vkAddressMode(m: string): number {
  switch (m) {
    case "repeat": return 0;
    case "mirror-repeat": return 1;
    default: return 2;
  }
}

export function vkCompareOp(c: string): number {
  switch (c) {
    case "never": return 0;
    case "less": return 1;
    case "equal": return 2;
    case "less-equal": return 3;
    case "greater": return 4;
    case "not-equal": return 5;
    case "greater-equal": return 6;
    default: return 7;
  }
}

// GPUTextureUsage -> VkImageUsageFlags. Every image can be copied from and to (clears,
// uploads, readback).
export function vkImageUsage(usage: number, depth: boolean): number {
  let out = 3;
  if ((usage & 4) !== 0) out = out | 4;
  if ((usage & 8) !== 0) out = out | 8;
  if ((usage & 16) !== 0) out = out | (depth ? 32 : 16);
  return out;
}

// GPUBufferUsage -> VkBufferUsageFlags. Every buffer can be copied from and to.
export function vkBufferUsage(usage: number): number {
  let out = 3;
  if ((usage & 0x10) !== 0) out = out | 0x40; // INDEX
  if ((usage & 0x20) !== 0) out = out | 0x80; // VERTEX
  if ((usage & 0x40) !== 0) out = out | 0x10; // UNIFORM
  if ((usage & 0x80) !== 0) out = out | 0x20; // STORAGE
  if ((usage & 0x100) !== 0) out = out | 0x100; // INDIRECT
  return out;
}

export function readHandle(slot: number): number {
  return mem.readUsize(slot, 0);
}
