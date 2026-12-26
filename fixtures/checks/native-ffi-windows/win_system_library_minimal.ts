// Minimo: uma DLL de sistema por nome. Compila no alvo windows e e recusado nos demais.
import { abi, foreign } from "native:ffi";
import type { usize } from "native:ffi";

const kernel = foreign.lib("Kernel32.dll");
const ticks = kernel.fn<() => usize>("GetTickCount64");

export function minimal_ticks(): number {
  return ticks() > 0 ? 0 : 1;
}
abi.c(minimal_ticks);
