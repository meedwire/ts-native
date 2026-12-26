// Negativo: chamar a DLL sem declarar a assinatura nao compila (nao ha chamada "solta").
import { foreign } from "native:ffi";

const kernel = foreign.lib("kernel32");
export const ticks = kernel.GetTickCount64();
