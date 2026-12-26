// Platform seam: the device factories of the backend for the target being compiled.
// ntsc resolves `./platform.ts` to `platform.macos.ts` on Darwin and `platform.android.ts` on
// Android (see ARCHITECTURE.md, "Seleção de módulos por plataforma"). This fallback is what
// every other target (and plain Bun tests) sees: no GPU.
import type { GPUAdapter, GPUDevice } from "./api.ts";

export async function requestAdapter(): Promise<GPUAdapter | null> {
  return null;
}

// Synchronous device creation for hosts that cannot wait on a Promise (native code calling
// into a compiled library has no event-loop turn). Null when there is no GPU.
export function createDeviceSync(): GPUDevice | null {
  return null;
}

// A native presentation target with no window, for tools and tests (macOS: a CAMetalLayer).
export function createNativeLayer(): number {
  throw new Error("WebGPU: this platform has no window-less presentation target");
}
