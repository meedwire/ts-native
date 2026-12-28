// Direct3D 12 / DXGI / D3DCompile bindings for the WebGPU backend, called from TS through native:ffi.
//
// System DLLs are bound by name at link time (`foreign.lib`); COM methods go through the object's vtable
// (`foreign.table("vtable")`, the slot is the literal index from layout.ts, checked against d3d12.h by layout.test.ts).
// Native memory for descriptors comes from a mark/release arena over one VirtualAlloc'd region (never the TS heap, which
// the GC may move). Handles travel as plain numbers; a COM pointer read back with `mem.readUsize` is passed to a
// ptr-typed parameter as-is. Descriptor handles (CPU and GPU) are plain 64-bit numbers passed by value as `usize`.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc } from "@meedwire/native-win32/memory";
import { win32WriteGuid } from "@meedwire/native-win32/guid";
import { win32WriteLine } from "@meedwire/native-win32/console";

// ---- scratch arena -------------------------------------------------------------------------------------------------

const D3D_ARENA_BYTES = 8 * 1024 * 1024;
let d3ArenaBase = 0;
let d3ArenaTop = 0;

// Address of `size` zeroed bytes aligned to 16; valid until the matching `d3Release`.
export function d3Temp(size: number): usize {
  if (d3ArenaBase === 0) {
    d3ArenaBase = win32PagesAlloc(D3D_ARENA_BYTES);
    if (d3ArenaBase === 0) throw new Error("WebGPU/D3D12: could not reserve the scratch arena");
  }
  const start = Math.ceil(d3ArenaTop / 16) * 16;
  d3ArenaTop = start + size;
  if (d3ArenaTop > D3D_ARENA_BYTES) throw new Error("WebGPU/D3D12: scratch arena exhausted");
  const address = d3ArenaBase + start;
  mem.fill(address, 0, size);
  return address;
}

export function d3Mark(): number {
  return d3ArenaTop;
}

export function d3Release(mark: number): void {
  d3ArenaTop = mark;
}

// A NUL-terminated ASCII copy of `text` in the arena (anything above 0x7f becomes '?').
export function d3TempString(text: string): usize {
  const p = d3Temp(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    mem.writeU8(p, i, code < 128 ? code : 63);
  }
  return p;
}

export function d3ReadString(p: ptr, offset: number, max: number): string {
  let out = "";
  for (let i = 0; i < max; i++) {
    const c = mem.readU8(p, offset + i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

// A GUID in the arena from its text form.
export function d3TempGuid(text: string): usize {
  const p = d3Temp(16);
  if (!win32WriteGuid(p, text)) throw new Error("WebGPU/D3D12: bad interface id " + text);
  return p;
}

// ---- system libraries ----------------------------------------------------------------------------------------------

const d3Kernel = foreign.lib("kernel32");
const d3QueryPerformanceCounter = d3Kernel.fn<(out: ptr) => i32>("QueryPerformanceCounter");
const d3QueryPerformanceFrequency = d3Kernel.fn<(out: ptr) => i32>("QueryPerformanceFrequency");
const d3CreateEvent = d3Kernel.fn<(attributes: ptr, manualReset: i32, initial: i32, name: ptr) => ptr>("CreateEventW");
const d3WaitForSingleObject = d3Kernel.fn<(handle: ptr, milliseconds: u32) => u32>("WaitForSingleObject");
const d3CloseHandle = d3Kernel.fn<(handle: ptr) => i32>("CloseHandle");
const d3GetEnvironmentVariable = d3Kernel.fn<(name: ptr, buffer: ptr, size: u32) => u32>("GetEnvironmentVariableA");

const d3d12Library = foreign.lib("d3d12");
export const d3CreateDevice = d3d12Library.fn<(adapter: ptr, minimumLevel: u32, iid: ptr, out: ptr) => i32>("D3D12CreateDevice");
export const d3SerializeRootSignature = d3d12Library.fn<(desc: ptr, version: u32, blob: ptr, errors: ptr) => i32>("D3D12SerializeRootSignature");
export const d3GetDebugInterface = d3d12Library.fn<(iid: ptr, out: ptr) => i32>("D3D12GetDebugInterface");

const d3CompilerLibrary = foreign.lib("d3dcompiler_47");
export const d3Compile = d3CompilerLibrary.fn<
  (source: ptr, length: usize, name: ptr, defines: ptr, include: ptr, entry: ptr, target: ptr, flags1: u32, flags2: u32, code: ptr, errors: ptr) => i32
>("D3DCompile");

// Microseconds on the performance counter (a double holds the 64-bit count exactly until 2^53).
let d3FrequencyPerMicro = 0;
export function d3NowMicros(): number {
  const cell = d3Temp(16);
  if (d3FrequencyPerMicro === 0) {
    d3QueryPerformanceFrequency(cell);
    d3FrequencyPerMicro = mem.readUsize(cell, 0) / 1000000;
  }
  d3QueryPerformanceCounter(cell);
  return mem.readUsize(cell, 0) / d3FrequencyPerMicro;
}

// An auto-reset event for fence waits.
export function d3NewEvent(): usize {
  return mem.addr(d3CreateEvent(0, 0, 0, 0));
}

// Waits up to `milliseconds` for `event`; true when it was signaled.
export function d3WaitEvent(event: usize, milliseconds: number): boolean {
  return d3WaitForSingleObject(event, milliseconds) === 0;
}

export function d3CloseEvent(event: usize): void {
  d3CloseHandle(event);
}

// Value of an environment variable ("" when unset).
export function d3Environment(name: string): string {
  const mark = d3Mark();
  const buffer = d3Temp(256);
  const length = d3GetEnvironmentVariable(d3TempString(name), buffer, 255);
  const text = length > 0 && length < 255 ? d3ReadString(buffer, 0, length) : "";
  d3Release(mark);
  return text;
}

// ---- COM methods --------------------------------------------------------------------------------------------------

const d3Com = foreign.table("vtable", { receiver: 0 });

export const d3ComRelease = d3Com.fn<(self: ptr) => u32>(2);
export const d3ComQueryInterface = d3Com.fn<(self: ptr, iid: ptr, out: ptr) => i32>(0);

// ID3D12Device
export const d3DeviceCreateCommandQueue = d3Com.fn<(self: ptr, desc: ptr, iid: ptr, out: ptr) => i32>(8);
export const d3DeviceCreateCommandAllocator = d3Com.fn<(self: ptr, type: u32, iid: ptr, out: ptr) => i32>(9);
export const d3DeviceCreateGraphicsPipelineState = d3Com.fn<(self: ptr, desc: ptr, iid: ptr, out: ptr) => i32>(10);
export const d3DeviceCreateCommandList = d3Com.fn<
  (self: ptr, nodeMask: u32, type: u32, allocator: ptr, state: ptr, iid: ptr, out: ptr) => i32
>(12);
export const d3DeviceCreateDescriptorHeap = d3Com.fn<(self: ptr, desc: ptr, iid: ptr, out: ptr) => i32>(14);
export const d3DeviceDescriptorIncrement = d3Com.fn<(self: ptr, type: u32) => u32>(15);
export const d3DeviceCreateRootSignature = d3Com.fn<(self: ptr, nodeMask: u32, blob: ptr, length: usize, iid: ptr, out: ptr) => i32>(16);
export const d3DeviceCreateCbv = d3Com.fn<(self: ptr, desc: ptr, handle: usize) => void>(17);
export const d3DeviceCreateSrv = d3Com.fn<(self: ptr, resource: ptr, desc: ptr, handle: usize) => void>(18);
export const d3DeviceCreateRtv = d3Com.fn<(self: ptr, resource: ptr, desc: ptr, handle: usize) => void>(20);
export const d3DeviceCreateSampler = d3Com.fn<(self: ptr, desc: ptr, handle: usize) => void>(22);
export const d3DeviceCopyDescriptorsSimple = d3Com.fn<(self: ptr, count: u32, destination: usize, source: usize, type: u32) => void>(24);
export const d3DeviceCreateCommittedResource = d3Com.fn<
  (self: ptr, heap: ptr, heapFlags: u32, desc: ptr, state: u32, clear: ptr, iid: ptr, out: ptr) => i32
>(27);
export const d3DeviceCreateFence = d3Com.fn<(self: ptr, initial: usize, flags: u32, iid: ptr, out: ptr) => i32>(36);
export const d3DeviceRemovedReason = d3Com.fn<(self: ptr) => i32>(37);
// ID3D12Device1
export const d3DeviceCreatePipelineLibrary = d3Com.fn<(self: ptr, data: ptr, bytes: usize, iid: ptr, out: ptr) => i32>(44);

// ID3D12PipelineLibrary
export const d3LibraryStore = d3Com.fn<(self: ptr, name: ptr, pipeline: ptr) => i32>(8);
export const d3LibraryLoadGraphics = d3Com.fn<(self: ptr, name: ptr, desc: ptr, iid: ptr, out: ptr) => i32>(9);
export const d3LibraryBytes = d3Com.fn<(self: ptr) => usize>(11);
export const d3LibrarySerialize = d3Com.fn<(self: ptr, out: ptr, bytes: usize) => i32>(12);

// ID3D12DescriptorHeap: the handle getters return a struct; C-style bindings pass the result slot after `this`.
export const d3HeapCpuStart = d3Com.fn<(self: ptr, out: ptr) => ptr>(9);
export const d3HeapGpuStart = d3Com.fn<(self: ptr, out: ptr) => ptr>(10);

// ID3D12CommandQueue, ID3D12CommandAllocator, ID3D12Fence
export const d3QueueExecute = d3Com.fn<(self: ptr, count: u32, lists: ptr) => void>(10);
export const d3QueueSignal = d3Com.fn<(self: ptr, fence: ptr, value: usize) => i32>(14);
export const d3AllocatorReset = d3Com.fn<(self: ptr) => i32>(8);
// The completed value is a UINT64 that reads as all ones on a removed device: a `ptr` result keeps that pattern (as -1)
// instead of aborting the runtime like an out-of-range `usize`.
const d3FenceCompletedRaw = d3Com.fn<(self: ptr) => ptr>(8);
export function d3FenceCompleted(fence: ptr): number {
  return mem.addr(d3FenceCompletedRaw(fence));
}
export const d3FenceSetEvent = d3Com.fn<(self: ptr, value: usize, event: ptr) => i32>(9);

// ID3D12Resource
export const d3ResourceMap = d3Com.fn<(self: ptr, subresource: u32, readRange: ptr, out: ptr) => i32>(8);
export const d3ResourceUnmap = d3Com.fn<(self: ptr, subresource: u32, writtenRange: ptr) => void>(9);
// GPU virtual addresses can sit in the upper canonical half (0xFFFF_xxxx_xxxx_xxxx on Intel): a `usize` result aborts the
// runtime (above the 61-bit lane), a `ptr` keeps the exact 64-bit pattern as a signed number, and base + offset stays exact.
const d3ResourceGpuAddressRaw = d3Com.fn<(self: ptr) => ptr>(11);
export function d3ResourceGpuAddress(resource: ptr): number {
  return mem.addr(d3ResourceGpuAddressRaw(resource));
}

// ID3D12GraphicsCommandList
export const d3ListClose = d3Com.fn<(self: ptr) => i32>(9);
export const d3ListReset = d3Com.fn<(self: ptr, allocator: ptr, state: ptr) => i32>(10);
export const d3ListDraw = d3Com.fn<(self: ptr, vertexCount: u32, instanceCount: u32, firstVertex: u32, firstInstance: u32) => void>(12);
export const d3ListDrawIndexed = d3Com.fn<
  (self: ptr, indexCount: u32, instanceCount: u32, firstIndex: u32, baseVertex: i32, firstInstance: u32) => void
>(13);
export const d3ListCopyBuffer = d3Com.fn<(self: ptr, destination: ptr, destinationOffset: usize, source: ptr, sourceOffset: usize, bytes: usize) => void>(15);
export const d3ListCopyTexture = d3Com.fn<
  (self: ptr, destination: ptr, x: u32, y: u32, z: u32, source: ptr, box: ptr) => void
>(16);
export const d3ListSetTopology = d3Com.fn<(self: ptr, topology: u32) => void>(20);
export const d3ListSetViewports = d3Com.fn<(self: ptr, count: u32, viewports: ptr) => void>(21);
export const d3ListSetScissors = d3Com.fn<(self: ptr, count: u32, rects: ptr) => void>(22);
export const d3ListSetBlendFactor = d3Com.fn<(self: ptr, factor: ptr) => void>(23);
export const d3ListSetPipeline = d3Com.fn<(self: ptr, state: ptr) => void>(25);
export const d3ListBarrier = d3Com.fn<(self: ptr, count: u32, barriers: ptr) => void>(26);
export const d3ListSetHeaps = d3Com.fn<(self: ptr, count: u32, heaps: ptr) => void>(28);
export const d3ListSetRootSignature = d3Com.fn<(self: ptr, signature: ptr) => void>(30);
export const d3ListSetRootTable = d3Com.fn<(self: ptr, index: u32, handle: ptr) => void>(32);
export const d3ListSetRootCbv = d3Com.fn<(self: ptr, index: u32, address: ptr) => void>(38);
export const d3ListSetIndexBuffer = d3Com.fn<(self: ptr, view: ptr) => void>(43);
export const d3ListSetVertexBuffers = d3Com.fn<(self: ptr, start: u32, count: u32, views: ptr) => void>(44);
export const d3ListSetRenderTargets = d3Com.fn<(self: ptr, count: u32, handles: ptr, singleRange: i32, depth: ptr) => void>(46);
export const d3ListClearRtv = d3Com.fn<(self: ptr, handle: usize, color: ptr, rectCount: u32, rects: ptr) => void>(48);

// ID3DBlob
const d3BlobPointerRaw = d3Com.fn<(self: ptr) => ptr>(3);
// The blob's data as a raw address (usable in struct fields and arithmetic).
export function d3BlobPointer(blob: ptr): usize {
  return mem.addr(d3BlobPointerRaw(blob));
}
export const d3BlobSize = d3Com.fn<(self: ptr) => usize>(4);

// ID3D12Debug
export const d3DebugEnable = d3Com.fn<(self: ptr) => void>(3);

// IDXGIFactory2, IDXGISwapChain1/3
export const d3FactoryCreateSwapChainForHwnd = d3Com.fn<
  (self: ptr, device: ptr, window: ptr, desc: ptr, fullscreen: ptr, restrictTo: ptr, out: ptr) => i32
>(15);
export const d3FactoryCreateSwapChainForComposition = d3Com.fn<(self: ptr, device: ptr, desc: ptr, restrictTo: ptr, out: ptr) => i32>(24);
export const d3SwapChainPresent = d3Com.fn<(self: ptr, interval: u32, flags: u32) => i32>(8);
export const d3SwapChainGetBuffer = d3Com.fn<(self: ptr, index: u32, iid: ptr, out: ptr) => i32>(9);
export const d3SwapChainResizeBuffers = d3Com.fn<(self: ptr, count: u32, width: u32, height: u32, format: u32, flags: u32) => i32>(13);
export const d3SwapChainCurrentBackBuffer = d3Com.fn<(self: ptr) => u32>(36);

// The monitors: which one a window is on, and the start of its next picture.
export const d3MonitorOfWindow = foreign.lib("user32").fn<(window: ptr, otherwise: u32) => ptr>("MonitorFromWindow");
export const d3AdapterEnumOutputs = d3Com.fn<(self: ptr, index: u32, out: ptr) => i32>(7);
export const d3OutputDescription = d3Com.fn<(self: ptr, desc: ptr) => i32>(7);
export const d3OutputWaitForVBlank = d3Com.fn<(self: ptr) => i32>(10);
export const DXGI_OUTPUT_DESC_SIZE = 96, DXGI_OUTPUT_DESC_MONITOR = 88;

// DirectComposition: what a window shows is a tree of visuals.
export const d3CompositionCreateDevice = foreign.lib("dcomp").fn<(rendering: ptr, iid: ptr, out: ptr) => i32>("DCompositionCreateDevice");
export const d3CompositionCommit = d3Com.fn<(device: ptr) => i32>(3);
export const d3CompositionTargetForWindow = d3Com.fn<(device: ptr, window: ptr, topmost: i32, out: ptr) => i32>(6);
export const d3CompositionCreateVisual = d3Com.fn<(device: ptr, out: ptr) => i32>(7);
export const d3CompositionSetRoot = d3Com.fn<(target: ptr, visual: ptr) => i32>(3);
export const d3CompositionSetContent = d3Com.fn<(visual: ptr, content: ptr) => i32>(15);

// ---- small helpers ------------------------------------------------------------------------------------------------

// A 64-bit pointer-sized value read from `address`.
export function d3ReadHandle(address: usize): usize {
  return mem.readUsize(address, 0);
}

// HRESULT as the hex text Windows documentation uses.
export function d3HresultText(hr: number): string {
  let value = hr < 0 ? hr + 4294967296 : hr;
  let text = "";
  for (let i = 0; i < 8; i++) {
    const digit = value % 16;
    text = String.fromCharCode(digit < 10 ? 48 + digit : 87 + digit) + text;
    value = (value - digit) / 16;
  }
  return "0x" + text;
}

// ---- trace ---------------------------------------------------------------------------------------------------------

// `NTWG_D3D12_TRACE=1` prints one line per backend step to the standard output (a crash then shows where it was).
let d3TraceState = 0;
export function d3Trace(text: string): void {
  if (d3TraceState === 0) d3TraceState = d3Environment("NTWG_D3D12_TRACE") === "1" ? 1 : 2;
  if (d3TraceState === 1) win32WriteLine("D3D12 " + text);
}
