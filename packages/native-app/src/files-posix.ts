// The files of macOS and Android, by the C library: `native:fs` does not reach Android yet.
import "native:string";
import { Date } from "native:date";
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import type { StoreFile } from "./store.ts";

const system = foreign.lib("c");
const make = system.fn<(folder: utf8, mode: i32) => i32>("mkdir");
const reach = system.fn<(path: utf8, how: i32) => i32>("access");
const openRead = system.fn<(path: utf8, flags: i32) => i32>("open");
const close = system.fn<(file: i32) => i32>("close");
const sizeAt = system.fn<(file: i32, offset: isize, from: i32) => isize>("lseek");
const take = system.fn<(file: i32, into: ptr, bytes: usize) => isize>("read");
const move = system.fn<(from: utf8, to: utf8) => i32>("rename");
const erase = system.fn<(path: utf8) => i32>("unlink");
const memory = system.fn<(bytes: usize) => ptr>("malloc"), release = system.fn<(at: ptr) => void>("free");
const onExit = system.fn<(run: ptr) => i32>("atexit");

const READ_ONLY = 0, THERE = 0, FROM_START = 0, FROM_END = 2, OWNER = 448;

/** Makes each folder of `path` under `root`, which is there. */
export function foldersUnder(root: string, path: string): string {
  let folder = root;
  for (const part of path.split("/")) {
    folder = folder + "/" + part;
    make(folder, OWNER);
    if (reach(folder, THERE) !== 0) throw new Error("native-app: could not make the folder " + folder);
  }
  return folder;
}

function withBytes<T>(bytes: number, run: (at: number) => T): T {
  const at = mem.addr(memory(bytes + 1));
  if (at === 0) throw new Error("native-app: no memory for " + bytes + " bytes");
  try { return run(at); } finally { release(at); }
}

function readWhole(path: string): Uint8Array | undefined {
  if (reach(path, THERE) !== 0) return undefined;
  const file = openRead(path, READ_ONLY);
  if (file < 0) throw new Error("native-app: could not open " + path);
  try {
    const size = sizeAt(file, 0, FROM_END);
    if (size < 0 || sizeAt(file, 0, FROM_START) !== 0) throw new Error("native-app: could not measure " + path);
    return withBytes(size, (at: number): Uint8Array => {
      let length = 0;
      while (length < size) {
        const got = take(file, at + length, size - length);
        if (got <= 0) throw new Error("native-app: could not read " + path);
        length += got;
      }
      const bytes = new Uint8Array(size);
      mem.copy(mem.bytes(bytes), at, size);
      return bytes;
    });
  } finally { close(file); }
}

export function fileAt(folder: string, name: string): StoreFile {
  const path = folder + "/" + name;
  return {
    read: (): Uint8Array | undefined => readWhole(path),
    exists: (): boolean => reach(path, THERE) === 0,
    remove: (): void => {
      if (reach(path, THERE) === 0 && erase(path) !== 0) throw new Error("native-app: could not delete " + path);
    },
    setAside: (): void => {
      if (move(path, path + ".bad-" + Date.now()) !== 0) throw new Error("native-app: could not set aside " + path);
    },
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
