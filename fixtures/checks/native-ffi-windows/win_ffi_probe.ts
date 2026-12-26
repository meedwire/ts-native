// Prova do FFI do Windows (compila no Mac, liga com zig, RODA no Windows): cada
// `probe_*` devolve 0 quando passou e um codigo de falha distinto senao.
//  - DLL de sistema por nome (kernel32, dxgi) e CRT (qsort);
//  - metodos COM pela vtable (IDXGIFactory1::EnumAdapters1 -> IDXGIAdapter1::GetDesc1);
//  - callback do sistema para TS (comparador de qsort) com alocacao dentro dele.
import "native:string";
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc, win32PagesFree, win32Scratch } from "../../../packages/native-win32/src/memory.ts";
import { win32Decimal, win32Hex, win32WriteLine } from "../../../packages/native-win32/src/console.ts";
import {
  DXGI_ADAPTER_DESC1_DESCRIPTION,
  DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS,
  DXGI_ADAPTER_DESC1_FLAGS,
  DXGI_ADAPTER_DESC1_SIZE,
  DXGI_ADAPTER_DESC1_VENDOR_ID,
  DXGI_ERROR_NOT_FOUND,
  dxgiAdapterGetDesc1Into,
  dxgiCreateFactory,
  dxgiEnumAdapters1,
  dxgiRelease,
} from "../../../packages/native-win32/src/dxgi.ts";

const probeKernel = foreign.lib("kernel32");
const probeTick = probeKernel.fn<() => usize>("GetTickCount64");
const probeCounter = probeKernel.fn<(out: ptr) => i32>("QueryPerformanceCounter");
const probeFrequency = probeKernel.fn<(out: ptr) => i32>("QueryPerformanceFrequency");

export function probe_time(): number {
  const first = probeTick();
  const second = probeTick();
  if (first <= 0 || second < first) return 1;
  const cell = win32Scratch(16);
  if (cell === 0 || probeFrequency(cell) === 0) return 2;
  const frequency = mem.readUsize(cell, 0);
  if (frequency < 1000) return 3;
  if (probeCounter(cell) === 0) return 4;
  const before = mem.readUsize(cell, 0);
  if (probeCounter(cell) === 0) return 5;
  const after = mem.readUsize(cell, 0);
  if (before <= 0 || after < before) return 6;
  win32WriteLine("time: ticks=" + win32Decimal(second) + " qpf=" + win32Decimal(frequency));
  return 0;
}
abi.c(probe_time);

export function probe_memory(): number {
  const size = 65536;
  const base = win32PagesAlloc(size);
  if (base === 0) return 1;
  for (let i = 0; i < size; i += 4) mem.writeU32(base, i, i ^ 0x5a5a5a5a);
  for (let i = 0; i < size; i += 4) {
    if (mem.readU32(base, i) !== ((i ^ 0x5a5a5a5a) >>> 0)) return 2;
  }
  if (!win32PagesFree(base)) return 3;
  // Liberar duas vezes e pedir 70 TiB tem que FALHAR: o erro do sistema chega ao TS.
  if (win32PagesFree(base)) return 4;
  if (win32PagesAlloc(70 * 1024 * 1024 * 1024 * 1024) !== 0) return 5;
  win32WriteLine("memory: VirtualAlloc/VirtualFree ok, falhas propagadas");
  return 0;
}
abi.c(probe_memory);

/** Texto ASCII do WCHAR[] de um DXGI_ADAPTER_DESC1; fora do ASCII vira `?`. */
function adapterName(desc: usize): string {
  let name = "";
  for (let i = 0; i < DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS; i++) {
    const code = mem.readU16(desc, DXGI_ADAPTER_DESC1_DESCRIPTION + i * 2);
    if (code === 0) break;
    name += code < 128 ? String.fromCharCode(code) : "?";
  }
  return name;
}

export function probe_com_dxgi(): number {
  const factory = dxgiCreateFactory();
  if (factory === 0) return 1;
  const out = win32Scratch(8);
  const desc = win32Scratch(DXGI_ADAPTER_DESC1_SIZE);
  if (out === 0 || desc === 0) return 2;
  let count = 0;
  let status = 0;
  for (let index = 0; index < 16; index++) {
    const hr = dxgiEnumAdapters1(factory, index, out);
    if (hr === DXGI_ERROR_NOT_FOUND) break;
    if (hr < 0) { status = 3; break; }
    const adapter = mem.readUsize(out, 0);
    if (adapter === 0) { status = 4; break; }
    if (dxgiAdapterGetDesc1Into(adapter, desc) < 0) { status = 5; }
    else {
      win32WriteLine("adapter " + win32Decimal(index) + ": " + adapterName(desc) + " vendor=0x" + win32Hex(mem.readU32(desc, DXGI_ADAPTER_DESC1_VENDOR_ID)) + " flags=" + win32Decimal(mem.readU32(desc, DXGI_ADAPTER_DESC1_FLAGS)));
      count++;
    }
    dxgiRelease(adapter);
    if (status !== 0) break;
  }
  // HRESULT de erro exato (sinal estendido do eax) para um indice que nao existe.
  const missing = dxgiEnumAdapters1(factory, 99, out);
  dxgiRelease(factory);
  if (status !== 0) return status;
  if (missing !== DXGI_ERROR_NOT_FOUND) return 6;
  return count > 0 ? 0 : 7;
}
abi.c(probe_com_dxgi);

const probeC = foreign.lib("c");
const probeQsort = probeC.fn<(base: ptr, count: usize, size: usize, compare: usize) => void>("qsort");
let probeCompareCalls = 0;
let probeChurnSink = 0;

/** Comparador chamado pelo qsort da CRT: entra no TS vindo de fora e ALOCA dentro. */
export function probe_compare(left: ptr, right: ptr): number {
  probeCompareCalls++;
  const garbage: number[][] = [];
  for (let i = 0; i < 24; i++) garbage.push([i, probeCompareCalls, i * 3]);
  probeChurnSink += garbage.length;
  const a = mem.readI32(left, 0);
  const b = mem.readI32(right, 0);
  return a < b ? -1 : a > b ? 1 : 0;
}
abi.c(probe_compare);

export function probe_callback(): number {
  const count = 4000;
  const data = win32Scratch(count * 4);
  if (data === 0) return 1;
  // Vivos no quadro de fora enquanto o sistema chama de volta: a coleta nao os pode levar.
  const outer = { tag: 77, label: "vivo", values: [10, 20, 30, 40] };
  let seed = 12345;
  for (let i = 0; i < count; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    mem.writeI32(data, i * 4, (seed % 20001) - 10000);
  }
  probeCompareCalls = 0;
  probeQsort(data, count, 4, foreign.addressOf(probe_compare));
  for (let i = 1; i < count; i++) {
    if (mem.readI32(data, i * 4 - 4) > mem.readI32(data, i * 4)) return 2;
  }
  if (probeCompareCalls < count) return 3;
  if (outer.tag !== 77 || outer.label !== "vivo" || outer.values.length !== 4 || outer.values[3] !== 40) return 4;
  win32WriteLine("callback: qsort " + win32Decimal(count) + " itens, " + win32Decimal(probeCompareCalls) + " chamadas ao comparador TS, sink=" + win32Decimal(probeChurnSink));
  return 0;
}
abi.c(probe_callback);

// Parametros de callback seguem o tipo DECLARADO: `u32` estreita os 32 bits baixos (a ABI
// da Microsoft deixa os altos de um UINT indefinidos) e `usize`/`ptr` carrega a palavra
// inteira de 64 bits (HWND, WPARAM, LPARAM). Sem tipo (`number`) o valor seria Int32.
const PROBE_WM_PAINT = 0x000f;
export function probe_window_message(message: u32): number {
  return message === PROBE_WM_PAINT ? 0 : 1;
}
abi.c(probe_window_message);

export function probe_window_word(word: usize): number {
  return word === 0x12340000000f ? 0 : 1;
}
abi.c(probe_window_word);
