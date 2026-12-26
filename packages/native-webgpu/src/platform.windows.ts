// Windows: WebGPU on Direct3D 12.
import { createD3d12DeviceSync, requestD3d12Adapter } from "./d3d12/device.ts";
import type { GPUAdapter, GPUDevice } from "./api.ts";

export async function requestAdapter(): Promise<GPUAdapter | null> {
  return requestD3d12Adapter();
}

export function createDeviceSync(): GPUDevice | null {
  return createD3d12DeviceSync();
}

export function createNativeLayer(): number {
  throw new Error("WebGPU: Windows has no window-less presentation target; the host hands over an HWND");
}
