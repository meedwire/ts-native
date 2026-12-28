// Files of Windows as bytes at an address: what a program keeps for itself between two runs.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc, win32PagesFree } from "./memory.ts";
import { readUtf8, readWide, withMemory, withWide } from "./text.ts";

const kernel = foreign.lib("kernel32");
const openFile = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const sizeOf = kernel.fn<(file: ptr, high: ptr) => u32>("GetFileSize");
const take = kernel.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const give = kernel.fn<(file: ptr, from: ptr, bytes: u32, gone: ptr, later: ptr) => i32>("WriteFile");
const closeHandle = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const move = kernel.fn<(from: ptr, to: ptr, flags: u32) => i32>("MoveFileExW");
const makeFolder = kernel.fn<(path: ptr, security: ptr) => i32>("CreateDirectoryW");
const variable = kernel.fn<(name: ptr, out: ptr, units: u32) => u32>("GetEnvironmentVariableW");

const READ = 0x80000000, WRITE = 0x40000000, SHARE_READ = 1, CREATE_ALWAYS = 2, OPEN_EXISTING = 3, NORMAL = 0x80, REPLACE = 1, NONE = 0xffffffff, PATH_UNITS = 1024;

// INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
function opened(path: string, access: number, how: number): number {
  const file = withWide(path, (at: number): number => mem.addr(openFile(at, access, SHARE_READ, 0, how, NORMAL, 0)));
  return file > 0 && file < NONE ? file : 0;
}
/** The bytes of a file, in pages of their own (`win32PagesFree`); `bytes` is 0 for one that is not there, is empty or has more than MOST. */
export function win32FileBytes(path: string, most: number): { address: number; bytes: number } {
  const file = opened(path, READ, OPEN_EXISTING);
  if (file === 0) return { address: 0, bytes: 0 };
  const bytes = sizeOf(file, 0), address = bytes > 0 && bytes <= most ? win32PagesAlloc(bytes) : 0;
  const whole = address !== 0 && withMemory(8, (got: number): boolean => take(file, address, bytes, got, 0) !== 0 && mem.readU32(got) === bytes);
  closeHandle(file);
  if (whole) return { address, bytes };
  if (address !== 0) win32PagesFree(address);
  return { address: 0, bytes: 0 };
}
/** Writes a file with another name first: a program that ends halfway leaves the old one whole. */
export function win32WriteFile(path: string, address: number, bytes: number): boolean {
  const next = path + ".next", file = opened(next, WRITE, CREATE_ALWAYS);
  if (file === 0) return false;
  const whole = withMemory(8, (gone: number): boolean => give(file, address, bytes, gone, 0) !== 0 && mem.readU32(gone) === bytes);
  closeHandle(file);
  return whole && withWide(next, (from: number): boolean => withWide(path, (to: number): boolean => move(from, to, REPLACE) !== 0));
}
/** The text of a small file, "" when it is not there. */
export function win32FileText(path: string): string {
  const { address, bytes } = win32FileBytes(path, 1 << 16);
  if (address === 0) return "";
  const text = readUtf8(address, bytes);
  win32PagesFree(address);
  return text;
}
/** The folder NAME among those that programs of this machine keep what they can make again in (%LOCALAPPDATA%); "" when there is none. */
export function win32LocalFolder(name: string): string {
  const local = withWide("LOCALAPPDATA", (what: number): string => withMemory(PATH_UNITS * 2, (at: number): string => {
    const units = variable(what, at, PATH_UNITS);
    return units === 0 || units >= PATH_UNITS ? "" : readWide(at);
  }));
  if (local === "") return "";
  const folder = local + "\\" + name;
  withWide(folder, (at: number): number => makeFolder(at, 0));
  return folder;
}
