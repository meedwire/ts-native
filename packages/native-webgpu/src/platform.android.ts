// Android: WebGPU on Vulkan.
import { createVulkanDeviceSync, requestVulkanAdapter } from "./vulkan/device.ts";
import type { GPUAdapter, GPUDevice } from "./api.ts";

export async function requestAdapter(): Promise<GPUAdapter | null> {
  return requestVulkanAdapter();
}

export function createDeviceSync(): GPUDevice | null {
  return createVulkanDeviceSync();
}

export function createNativeLayer(): number {
  throw new Error("WebGPU: Android has no window-less presentation target; the host hands over an ANativeWindow");
}
