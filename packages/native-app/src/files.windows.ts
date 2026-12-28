// Windows: %APPDATA%\<id>, as the shell says where it is.
import "native:string";
import { Date } from "native:date";
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readWide, withMemory, withWide } from "@meedwire/native-win32/text";
import { checkName, noId } from "./folder-name.ts";
import type { StoreFile } from "./store.ts";

const shell = foreign.lib("shell32"), kernel = foreign.lib("kernel32"), runtime = foreign.lib("c");
const folderPath = shell.fn<(window: ptr, which: i32, token: ptr, flags: u32, out: ptr) => i32>("SHGetFolderPathW");
const make = kernel.fn<(path: ptr, security: ptr) => i32>("CreateDirectoryW");
const attributes = kernel.fn<(path: ptr) => u32>("GetFileAttributesW");
const openFile = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const sizeOf = kernel.fn<(file: ptr, high: ptr) => u32>("GetFileSize");
const take = kernel.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const give = kernel.fn<(file: ptr, from: ptr, bytes: u32, gone: ptr, later: ptr) => i32>("WriteFile");
const sync = kernel.fn<(file: ptr) => i32>("FlushFileBuffers");
const close = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const move = kernel.fn<(from: ptr, to: ptr, flags: u32) => i32>("MoveFileExW");
const lastError = kernel.fn<() => u32>("GetLastError");
const onExit = runtime.fn<(run: ptr) => i32>("atexit");
const moduleName = kernel.fn<(module: ptr, out: ptr, units: u32) => u32>("GetModuleFileNameW");

const APPDATA = 0x1a, PATH_BYTES = 520, PATH_UNITS = 1024, NONE = 0xffffffff, NOT_THERE = 2, NO_PATH = 3;
const READ = 0x80000000, WRITE = 0x40000000, SHARE_READ = 1, CREATE_ALWAYS = 2, OPEN_EXISTING = 3, NORMAL = 0x80, REPLACE = 1, THROUGH = 8;

function failed(what: string): Error { return new Error("native-app: could not " + what + " (" + lastError() + ")"); }
// INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
function isOpen(file: number): boolean { return file > 0 && file < NONE; }

// What the build of the app left beside the program (`ts-native-ui-app/src/hosts.ts`): its id, and the scheme of its addresses.
export function appInfo(): { program: string; id: string | undefined; scheme: string | undefined } {
  const program = withMemory(PATH_UNITS * 2, (at: number): string => {
    const units = moduleName(0, at, PATH_UNITS);
    if (units === 0 || units === PATH_UNITS) throw new Error("native-app: Windows does not say where the program is");
    return readWide(at);
  });
  const bytes = readWhole(program.slice(0, program.lastIndexOf("\\")) + "\\resources\\app.txt");
  const lines = bytes === undefined ? [] : new TextDecoder().decode(bytes).split("\n");
  return { program, id: lines[0] === "" ? undefined : lines[0], scheme: lines[1] === "" ? undefined : lines[1] };
}

export function privateFolder(id: string | undefined): string {
  const chosen = checkName(id ?? appInfo().id ?? noId(), "an app id");
  const roaming = withMemory(PATH_BYTES, (at: number): string => {
    if (folderPath(0, APPDATA, 0, 0, at) !== 0) throw new Error("native-app: Windows gives no folder for the data of apps");
    return readWide(at);
  });
  const folder = roaming + "\\" + chosen;
  withWide(folder, (at: number): void => {
    make(at, 0);
    if (attributes(at) === NONE) throw failed("make the folder " + folder);
  });
  return folder;
}

export function readWhole(path: string): Uint8Array | undefined {
  const file = withWide(path, (at: number): number => {
    const opened = mem.addr(openFile(at, READ, SHARE_READ, 0, OPEN_EXISTING, NORMAL, 0));
    if (isOpen(opened)) return opened;
    const code = lastError();
    if (code === NOT_THERE || code === NO_PATH) return 0;
    throw new Error("native-app: could not open " + path + " (" + code + ")");
  });
  if (file === 0) return undefined;
  try {
    const size = sizeOf(file, 0);
    if (size === NONE) throw failed("measure " + path);
    return withMemory(size + 8, (at: number): Uint8Array => {
      let length = 0;
      while (length < size) {
        if (take(file, at + 8 + length, size - length, at, 0) === 0 || mem.readU32(at) === 0) throw failed("read " + path);
        length += mem.readU32(at);
      }
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i++) bytes[i] = mem.readU8(at, 8 + i);
      return bytes;
    });
  } finally { close(file); }
}

function writeWhole(path: string, bytes: Uint8Array): void {
  const beside = path + ".new";
  const written = withWide(beside, (at: number): boolean => {
    const file = mem.addr(openFile(at, WRITE, 0, 0, CREATE_ALWAYS, NORMAL, 0));
    if (!isOpen(file)) return false;
    try {
      return withMemory(bytes.length + 8, (data: number): boolean => {
        for (let i = 0; i < bytes.length; i++) mem.writeU8(data, 8 + i, bytes[i] ?? 0);
        return give(file, data + 8, bytes.length, data, 0) !== 0 && mem.readU32(data) === bytes.length && sync(file) !== 0;
      });
    } finally { close(file); }
  });
  if (!written || !renamed(beside, path, REPLACE | THROUGH)) throw failed("write " + path);
}
function renamed(from: string, to: string, flags: number): boolean {
  return withWide(from, (source: number): boolean => withWide(to, (target: number): boolean => move(source, target, flags) !== 0));
}

export function fileAt(folder: string, name: string): StoreFile {
  const path = folder + "\\" + name;
  return {
    read: (): Uint8Array | undefined => readWhole(path),
    write: (bytes: Uint8Array): void => writeWhole(path, bytes),
    setAside: (): void => { if (!renamed(path, path + ".bad-" + Date.now(), THROUGH)) throw failed("set aside " + path); },
  };
}

let ending: (() => void)[] | undefined;
function native_app_ending(): void { for (const run of ending ?? []) run(); }
abi.c(native_app_ending);
export function atEnd(run: () => void): void {
  if (ending === undefined) {
    ending = [];
    onExit(foreign.addressOf(native_app_ending));
  }
  ending.push(run);
}
