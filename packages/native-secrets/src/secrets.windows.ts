// Windows: the registry of the person, encrypted by DPAPI: only the account that wrote a secret reads it.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readUtf8, withMemory, withWide } from "@meedwire/native-win32/text";

const kernel = foreign.lib("kernel32"), crypt = foreign.lib("crypt32"), registry = foreign.lib("advapi32");
const localFree = kernel.fn<(data: ptr) => ptr>("LocalFree");
const lastError = kernel.fn<() => u32>("GetLastError");
const protect = crypt.fn<(open: ptr, about: ptr, more: ptr, kept: ptr, prompt: ptr, flags: u32, out: ptr) => i32>("CryptProtectData");
const unprotect = crypt.fn<(shut: ptr, about: ptr, more: ptr, kept: ptr, prompt: ptr, flags: u32, out: ptr) => i32>("CryptUnprotectData");
const valueSet = registry.fn<(root: usize, key: ptr, name: ptr, kind: u32, data: ptr, bytes: u32) => i32>("RegSetKeyValueW");
const valueGet = registry.fn<(root: usize, key: ptr, name: ptr, flags: u32, kind: ptr, data: ptr, bytes: ptr) => i32>("RegGetValueW");
const valueDelete = registry.fn<(root: usize, key: ptr, name: ptr) => i32>("RegDeleteKeyValueW");

const CURRENT_USER = 0x80000001, BINARY = 3, ONLY_BINARY = 8, NOT_FOUND = 2, NO_QUESTION = 1;

function failed(what: string, code: number): Error { return new Error("native-secrets: could not " + what + " (" + code + ")"); }

// A block of bytes for DPAPI is its size and its address; the one it gives back is of the system until `localFree`.
function sealed<T>(shut: boolean, at: number, bytes: number, run: (at: number, bytes: number) => T): T {
  return withMemory(32, (blocks: number): T => {
    mem.writeU32(blocks, 0, bytes);
    mem.writeUsize(blocks, 8, at);
    const done = shut ? protect(blocks, 0, 0, 0, 0, NO_QUESTION, blocks + 16) : unprotect(blocks, 0, 0, 0, 0, NO_QUESTION, blocks + 16);
    if (done === 0) throw failed(shut ? "encrypt a secret" : "decrypt a secret", lastError());
    const out = mem.readUsize(blocks, 24);
    try { return run(out, mem.readU32(blocks, 16)); } finally { localFree(out); }
  });
}
function withPlace<T>(service: string, account: string, run: (key: number, name: number) => T): T {
  return withWide("Software\\" + service, (key: number): T => withWide(account, (name: number): T => run(key, name)));
}
export function readSecret(service: string, account: string): string | undefined {
  return withPlace(service, account, (key: number, name: number): string | undefined => withMemory(8, (size: number): string | undefined => {
    const status = valueGet(CURRENT_USER, key, name, ONLY_BINARY, 0, 0, size);
    if (status === NOT_FOUND) return undefined;
    if (status !== 0) throw failed("read a secret", status);
    return withMemory(mem.readU32(size), (data: number): string => {
      const again = valueGet(CURRENT_USER, key, name, ONLY_BINARY, 0, data, size);
      if (again !== 0) throw failed("read a secret", again);
      return sealed(false, data, mem.readU32(size), readUtf8);
    });
  }));
}
export function writeSecret(service: string, account: string, value: string): void {
  const bytes = new TextEncoder().encode(value);
  withPlace(service, account, (key: number, name: number): void => withMemory(bytes.length + 1, (at: number): void => {
    for (let i = 0; i < bytes.length; i++) mem.writeU8(at, i, bytes[i] ?? 0);
    sealed(true, at, bytes.length, (data: number, size: number): void => {
      const status = valueSet(CURRENT_USER, key, name, BINARY, data, size);
      if (status !== 0) throw failed("write a secret", status);
    });
  }));
}
export function removeSecret(service: string, account: string): boolean {
  const status = withPlace(service, account, (key: number, name: number): number => valueDelete(CURRENT_USER, key, name));
  if (status !== 0 && status !== NOT_FOUND) throw failed("remove a secret", status);
  return status === 0;
}
