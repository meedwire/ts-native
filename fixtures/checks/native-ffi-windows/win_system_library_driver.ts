// Uma biblioteca de sistema que não é `.dll`: a fila de impressão mora em `winspool.drv`. Compila no alvo windows e é recusado nos demais.
import { abi, foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";

const spooler = foreign.lib("WinSpool.drv");
const closePrinter = spooler.fn<(printer: ptr) => i32>("ClosePrinter");

export function driver_close(): number {
  return closePrinter(0);
}
abi.c(driver_close);
