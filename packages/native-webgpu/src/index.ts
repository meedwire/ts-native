// native-webgpu: WebGPU for ts-native. The API surface lives in api.ts; the Metal
// implementation (macOS) in metal/, the Vulkan one (Android) in vulkan/. The backend for the
// target is selected by the platform files (platform.macos.ts, platform.android.ts).
export {
  GPUBufferUsage,
  GPUColorWrite,
  GPUMapMode,
  GPUShaderStage,
  GPUTextureUsage,
  bufferBinding,
} from "./api.ts";
export type {
  GPUAdapter,
  GPUBindGroup,
  GPUBindGroupDescriptor,
  GPUBindGroupLayout,
  GPUBindGroupLayoutDescriptor,
  GPUBlendState,
  GPUBuffer,
  GPUBufferDescriptor,
  GPUCanvasAlphaMode,
  GPUColor,
  GPUCommandBuffer,
  GPUCommandEncoder,
  GPUDevice,
  GPUExtent3D,
  GPUPipelineLayout,
  GPUQueue,
  GPURenderPassEncoder,
  GPURenderPipeline,
  GPURenderPipelineDescriptor,
  GPUSampler,
  GPUShaderModule,
  GPUSurface,
  GPUTexture,
  GPUTextureDescriptor,
  GPUTextureFormat,
  GPUTextureView,
  GPUVertexAttribute,
  GPUVertexBufferLayout,
} from "./api.ts";
export { createDeviceSync, createNativeLayer, requestAdapter } from "./platform.ts";
