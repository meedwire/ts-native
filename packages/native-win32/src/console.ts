// Saida padrao do processo pelo kernel32 (sem CRT): UTF-8 do texto TS para WriteFile.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc } from "./memory.ts";

const consoleKernel = foreign.lib("kernel32");
const consoleGetStdHandle = consoleKernel.fn<(which: i32) => ptr>("GetStdHandle");
const consoleWriteFile = consoleKernel.fn<(handle: ptr, buffer: ptr, count: u32, written: ptr, overlapped: ptr) => i32>("WriteFile");

const CONSOLE_STD_OUTPUT = -11;
const CONSOLE_CHUNK_BYTES = 4096;
let consoleBuffer: usize = 0;

/** Os bytes `from` a `to` de `text` em `consoleBuffer`. */
function consoleCopy(text: string, from: number, to: number): void {
  for (let i = from; i < to; i++) mem.writeU8(consoleBuffer, i - from, text.byteAt(i));
}

/** Escreve `text` e uma quebra de linha na saida padrao; `false` se o sistema recusar. */
export function win32WriteLine(text: string): boolean {
  if (consoleBuffer === 0) consoleBuffer = win32PagesAlloc(4096 + 64);
  if (consoleBuffer === 0) return false;
  const written = consoleBuffer + 4096;
  const handle = consoleGetStdHandle(CONSOLE_STD_OUTPUT);
  const line = text + "\n";
  const size = line.byteLength;
  let from = 0;
  while (from < size) {
    let to = Math.min(size, from + CONSOLE_CHUNK_BYTES);
    // Uma letra nao se parte entre duas escritas.
    while (to < size && to > from + 1 && (line.byteAt(to) & 0xc0) === 0x80) to -= 1;
    consoleCopy(line, from, to);
    if (consoleWriteFile(handle, consoleBuffer, to - from, written, 0) === 0) return false;
    from = to;
  }
  return true;
}

/**
 * Texto decimal de um inteiro nao negativo (< 2^53), sem passar pela formatacao de
 * numero do runtime. Valor negativo ou nao inteiro vira `"?"`.
 */
export function win32Decimal(value: number): string {
  if (!(value >= 0) || value !== Math.floor(value)) return "?";
  if (value === 0) return "0";
  let text = "";
  let rest = value;
  while (rest > 0) {
    const digit = rest % 10;
    text = String.fromCharCode(48 + digit) + text;
    rest = (rest - digit) / 10;
  }
  return text;
}

/** Texto hexadecimal minusculo de um inteiro nao negativo (< 2^53). */
export function win32Hex(value: number): string {
  if (!(value >= 0) || value !== Math.floor(value)) return "?";
  if (value === 0) return "0";
  let text = "";
  let rest = value;
  while (rest > 0) {
    const digit = rest % 16;
    text = String.fromCharCode(digit < 10 ? 48 + digit : 87 + digit) + text;
    rest = (rest - digit) / 16;
  }
  return text;
}
