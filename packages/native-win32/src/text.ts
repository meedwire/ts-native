// Text and short-lived memory for the calls of Windows, which take UTF-16.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const kernel = foreign.lib("kernel32");
const globalAlloc = kernel.fn<(flags: u32, bytes: usize) => ptr>("GlobalAlloc");
const globalFree = kernel.fn<(data: ptr) => ptr>("GlobalFree");
const toWide = kernel.fn<(page: u32, flags: u32, text: utf8, bytes: i32, out: ptr, room: i32) => i32>("MultiByteToWideChar");
const fromWide = kernel.fn<(page: u32, flags: u32, text: ptr, units: i32, out: ptr, room: i32, unknown: ptr, used: ptr) => i32>("WideCharToMultiByte");
const lastError = kernel.fn<() => u32>("GetLastError");

const UTF8 = 65001;

/** Memory of the system for as long as `run` takes. */
export function withMemory<T>(bytes: number, run: (at: number) => T): T {
  const at = mem.addr(globalAlloc(0x40, bytes));
  if (at === 0) throw new Error("native-win32: could not get memory (" + lastError() + ")");
  try { return run(at); } finally { globalFree(at); }
}
/** The units of a text in UTF-16, with the zero at its end. */
export function wideLength(text: string): number { return toWide(UTF8, 0, text, -1, 0, 0); }
export function writeWide(text: string, at: number, units: number): void { toWide(UTF8, 0, text, -1, at, units); }
/** The text in UTF-16 for as long as `run` takes. */
export function withWide<T>(text: string, run: (at: number) => T): T {
  const units = wideLength(text);
  return withMemory(units * 2, (at: number): T => {
    writeWide(text, at, units);
    return run(at);
  });
}
/** A text in UTF-16 that ends in a zero. */
export function readWide(wide: number): string {
  const bytes = fromWide(UTF8, 0, wide, -1, 0, 0, 0, 0);
  return withMemory(bytes, (at: number): string => {
    fromWide(UTF8, 0, wide, -1, at, bytes, 0, 0);
    return readUtf8(at, bytes - 1);
  });
}
export function readUtf8(at: number, bytes: number): string {
  const read = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i++) read[i] = mem.readU8(at, i);
  return new TextDecoder().decode(read);
}
