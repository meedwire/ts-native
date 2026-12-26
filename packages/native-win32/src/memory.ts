// Memoria nativa do Windows para estruturas de FFI: paginas de VirtualAlloc (nunca o
// heap do runtime, que o GC move/coleta) e um alocador de bump por cima delas.
import { foreign } from "native:ffi";
import type { ptr, u32, usize, i32 } from "native:ffi";
import { mem } from "native:mem";

const win32Kernel = foreign.lib("kernel32");
const win32VirtualAlloc = win32Kernel.fn<(address: ptr, size: usize, allocationType: u32, protect: u32) => ptr>("VirtualAlloc");
const win32VirtualFree = win32Kernel.fn<(address: ptr, size: usize, freeType: u32) => i32>("VirtualFree");

const WIN32_MEM_COMMIT_RESERVE = 0x3000;
const WIN32_MEM_RELEASE = 0x8000;
const WIN32_PAGE_READWRITE = 0x04;
const WIN32_ARENA_BYTES = 1 << 20;

let win32ArenaBase = 0;
let win32ArenaUsed = 0;

/** Pagina(s) novas zeradas; `0` quando o sistema recusa. Devolva com `win32PagesFree`. */
export function win32PagesAlloc(bytes: usize): usize {
  return mem.addr(win32VirtualAlloc(0, bytes, WIN32_MEM_COMMIT_RESERVE, WIN32_PAGE_READWRITE));
}

/** `true` quando o sistema aceitou liberar a regiao inteira. */
export function win32PagesFree(address: usize): boolean {
  return win32VirtualFree(address, 0, WIN32_MEM_RELEASE) !== 0;
}

/**
 * Bytes zerados de uma arena de 1 MiB que vive o processo todo (estruturas de
 * chamada, GUIDs, buffers de saida). Alinhado a 16. `0` quando a arena esgota.
 */
export function win32Scratch(bytes: usize): usize {
  if (win32ArenaBase === 0) win32ArenaBase = win32PagesAlloc(WIN32_ARENA_BYTES);
  const size = (bytes + 15) & ~15;
  if (win32ArenaBase === 0 || win32ArenaUsed + size > WIN32_ARENA_BYTES) return 0;
  const address = win32ArenaBase + win32ArenaUsed;
  win32ArenaUsed += size;
  return address;
}
