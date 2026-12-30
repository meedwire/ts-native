// The window of the system on Windows: an HWND, files next to the program, and pictures by WIC. `quad-surface.ts` is the same for macOS.
import { GPUTextureUsage } from "@meedwire/native-webgpu";
import type { GPUCommandEncoder, GPUDevice, GPUTextureFormat, GPUTextureView } from "@meedwire/native-webgpu";
import { D3D12Device, createD3d12DeviceSync } from "@meedwire/native-webgpu/d3d12/device";
import type { D3D12Surface } from "@meedwire/native-webgpu/d3d12/device";
import { keepPipelinesIn } from "@meedwire/native-webgpu/d3d12/pipeline-library";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { FILTER_STAGES } from "./generated/filter-dxbc.ts";
import { QUAD_STAGES } from "./generated/quad-dxbc.ts";
import { FILTER_WGSL, QUAD_WGSL } from "./quad-shader.ts";

export { closePicture, openPicture, pictureState, setQuadResources } from "./quad-picture-file.windows.ts";

// What the driver compiled stays in a folder of the app for this machine.
export function setProgramFolder(folder: string): void { keepPipelinesIn(folder + "\\gpu-programs.bin"); }
export function keepPrograms(): void { D3D12Device.shared?.pipelines.save(); }
export function quadSurfaceFormat(): GPUTextureFormat { return "bgra8unorm"; }
// THROUGH: what is under the page is seen where the page is open.
export function openQuadSurface(handle: number, through: boolean): QuadSurface | undefined {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createD3d12DeviceSync();
  return device === null || handle === 0 ? undefined : new QuadSurface(device, device.createSurface(handle), through);
}
/** Where one window draws. */
export class QuadSurface {
  constructor(readonly device: D3D12Device, readonly own: D3D12Surface, readonly through: boolean) {}
  fitTo(width: number, height: number): void {
    if (width > 0 && height > 0) this.own.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT, this.through ? "premultiplied" : "opaque");
  }
  // SETTLE puts the components of the system where this picture has them, so that both reach the screen together.
  presentQuads(record: (device: GPUDevice, target: GPUTextureView, encoder: GPUCommandEncoder) => void, settle: () => void): void {
    const { device, own } = this;
    if (this.through) own.beforePresent = settle;
    const target = own.getCurrentTexture().createView(), encoder = device.createCommandEncoder();
    record(device, target, encoder);
    device.queue.submit([encoder.finish()]);
  }
  // The window is gone: so are the pictures it was shown with.
  giveBack(): void { this.own.destroy(); }
}
