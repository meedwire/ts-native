import { D3D12Device } from "../src/d3d12/device.ts";
export function uploadRounds(): number { return D3D12Device.shared === null ? -1 : D3D12Device.shared.queue.signaled; }
