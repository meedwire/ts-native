// DXGI (IDXGIFactory1, IDXGIAdapter1): metodos COM chamados pela vtable, cada um com
// a assinatura nativa declarada. Os indices de slot saem do dxgi.h (mingw): IUnknown
// 0-2, IDXGIObject 3-6, depois os metodos proprios da interface.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { win32Scratch } from "./memory.ts";
import { win32WriteGuid } from "./guid.ts";

const dxgiLibrary = foreign.lib("dxgi");
const dxgiCreateFactory1 = dxgiLibrary.fn<(iid: ptr, out: ptr) => i32>("CreateDXGIFactory1");

const dxgiCom = foreign.table("vtable", { receiver: 0 });
/** IUnknown::Release: devolve a contagem restante. */
export const dxgiRelease = dxgiCom.fn<(self: ptr) => u32>(2);
const dxgiFactoryEnumAdapters1 = dxgiCom.fn<(self: ptr, index: u32, out: ptr) => i32>(12);
const dxgiAdapterGetDesc1 = dxgiCom.fn<(self: ptr, desc: ptr) => i32>(10);

/** HRESULT de `IDXGIFactory1::EnumAdapters1` quando nao ha mais adaptadores. */
export const DXGI_ERROR_NOT_FOUND = -2005270526;
const DXGI_IID_FACTORY1 = "770aae78-f26f-4dba-a829-253c83d1b387";

export {
  DXGI_ADAPTER_DESC1_DESCRIPTION,
  DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS,
  DXGI_ADAPTER_DESC1_DEDICATED_VIDEO_MEMORY,
  DXGI_ADAPTER_DESC1_DEVICE_ID,
  DXGI_ADAPTER_DESC1_FLAGS,
  DXGI_ADAPTER_DESC1_SIZE,
  DXGI_ADAPTER_DESC1_VENDOR_ID,
} from "./dxgi-layout.ts";

/** Endereco de um IDXGIFactory1 novo (0 quando a criacao falha); libere com `dxgiRelease`. */
export function dxgiCreateFactory(): usize {
  const iid = win32Scratch(16);
  const out = win32Scratch(8);
  if (iid === 0 || out === 0 || !win32WriteGuid(iid, DXGI_IID_FACTORY1)) return 0;
  if (dxgiCreateFactory1(iid, out) < 0) return 0;
  return mem.readUsize(out, 0);
}

/**
 * `IDXGIFactory1::EnumAdapters1`. Devolve o HRESULT; em sucesso `out` (8 bytes)
 * recebe o IDXGIAdapter1*, que o chamador libera com `dxgiRelease`.
 */
export function dxgiEnumAdapters1(factory: usize, index: number, out: usize): i32 {
  return dxgiFactoryEnumAdapters1(factory, index, out);
}

/** `IDXGIAdapter1::GetDesc1` escrevendo um DXGI_ADAPTER_DESC1 em `desc`. */
export function dxgiAdapterGetDesc1Into(adapter: usize, desc: usize): i32 {
  return dxgiAdapterGetDesc1(adapter, desc);
}
