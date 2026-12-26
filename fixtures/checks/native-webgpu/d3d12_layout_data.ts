// native-webgpu / Direct3D 12: the layout module (struct sizes, offsets, vtable slots, IIDs) is pure data that compiles
// on any host. The execution proof (real adapters, off-screen) is scripts/windows/d3d12-prove.ts on a Windows machine.
import { console } from "native:console";
import "native:string";
import { D3D12_PSO_DESC_SIZE, D3D12_RESOURCE_DESC_SIZE, IID_ID3D12_DEVICE } from "../../../packages/native-webgpu/src/d3d12/layout.ts";

console.log("D3D12_LAYOUT " + D3D12_PSO_DESC_SIZE + " " + D3D12_RESOURCE_DESC_SIZE + " " + IID_ID3D12_DEVICE.length);
