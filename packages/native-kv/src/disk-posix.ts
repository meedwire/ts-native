// The disk of macOS, iOS, Android and Linux, by the C library. The bytes go from the array to the system as they are, with no copy between.
// The lock is the one of `flock`: it is of the open file, so a second disk of this process is refused as one of another process is.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import type { Disk } from "./disk-contract.ts";

const system = foreign.lib("c");
// `open` is variadic: the mode goes after the two arguments that have a name.
const open = system.fn<(path: utf8, flags: i32, mode: i32) => i32>("open", { variadicFixedArity: 2 });
const shut = system.fn<(file: i32) => i32>("close");
const lock = system.fn<(file: i32, how: i32) => i32>("flock");
const seek = system.fn<(file: i32, offset: isize, from: i32) => isize>("lseek");
const take = system.fn<(file: i32, into: ptr, bytes: usize) => isize>("read");
const give = system.fn<(file: i32, from: ptr, bytes: usize) => isize>("write");
const shorten = system.fn<(file: i32, length: isize) => i32>("ftruncate");
const flush = system.fn<(file: i32) => i32>("fsync");
const move = system.fn<(from: utf8, to: utf8) => i32>("rename");
const drop = system.fn<(path: utf8) => i32>("unlink");

/** The numbers of `open` that are not the same in every system. */
export interface OpenFlags {
  create: number;
  truncate: number;
  append: number;
  closeOnExec: number;
}

const READ_ONLY = 0, READ_WRITE = 2, FROM_START = 0, FROM_END = 2, ALONE_NOW = 2 | 4, OWNER_FILE = 384;

function writeAll(file: number, bytes: Uint8Array): boolean {
  let done = 0;
  while (done < bytes.length) {
    const gone = give(file, mem.addr(mem.bytes(bytes)) + done, bytes.length - done);
    if (gone <= 0) return false;
    done += gone;
  }
  return true;
}

export function posixDisk(path: string, flags: OpenFlags): Disk {
  const writing = READ_WRITE | flags.create | flags.append | flags.closeOnExec;
  let file = open(path, writing, OWNER_FILE);
  if (file < 0) throw new Error("native-kv: could not open " + path);
  if (lock(file, ALONE_NOW) !== 0) {
    shut(file);
    throw new Error("native-kv: " + path + " is already open, here or in another process");
  }
  let size = seek(file, 0, FROM_END), broken = false;
  // The file that the last `replace` left behind stays locked until the next: who opened it just before the change of name cannot take it.
  let old = -1;

  function cut(length: number): void {
    if (length >= size) return;
    if (shorten(file, length) !== 0) throw new Error("native-kv: could not cut " + path);
    size = length;
  }

  return {
    read: (): Uint8Array | undefined => {
      // The lock needs a file, so an empty one stands for none.
      if (size === 0) return undefined;
      if (size < 0 || seek(file, 0, FROM_START) !== 0) throw new Error("native-kv: could not measure " + path);
      const bytes = new Uint8Array(size);
      let done = 0;
      while (done < bytes.length) {
        const got = take(file, mem.addr(mem.bytes(bytes)) + done, bytes.length - done);
        if (got <= 0) throw new Error("native-kv: could not read " + path);
        done += got;
      }
      return bytes;
    },
    append: (bytes: Uint8Array): void => {
      if (broken) throw new Error("native-kv: " + path + " has a part of a write at its end, which could not be cut");
      if (writeAll(file, bytes)) {
        size += bytes.length;
        return;
      }
      broken = shorten(file, size) !== 0;
      throw new Error("native-kv: could not write " + path);
    },
    cut,
    replace: (bytes: Uint8Array): void => {
      const beside = path + ".new";
      // Locked before it is emptied and before it has the name: there is no moment in which the name is of a file without lock.
      const fresh = open(beside, writing, OWNER_FILE);
      if (fresh < 0) throw new Error("native-kv: could not make " + beside);
      if (lock(fresh, ALONE_NOW) !== 0 || shorten(fresh, 0) !== 0 || !writeAll(fresh, bytes) || flush(fresh) !== 0 || move(beside, path) !== 0) {
        shut(fresh);
        // Half a copy would keep a full disk full.
        drop(beside);
        throw new Error("native-kv: could not replace " + path);
      }
      if (old >= 0) shut(old);
      old = file;
      file = fresh;
      size = bytes.length;
      // The new name is of the folder, which is synced too.
      const slash = path.lastIndexOf("/");
      const folder = open(slash < 0 ? "." : path.slice(0, slash + 1), READ_ONLY | flags.closeOnExec, 0);
      if (folder >= 0) {
        flush(folder);
        shut(folder);
      }
    },
    sync: (): void => {
      if (flush(file) !== 0) throw new Error("native-kv: could not sync " + path);
    },
    keepBad: (bytes: Uint8Array): void => {
      const bad = path + ".bad";
      const kept = open(bad, writing | flags.truncate, OWNER_FILE);
      if (kept < 0) throw new Error("native-kv: could not make " + bad);
      const written = writeAll(kept, bytes) && flush(kept) === 0;
      if (shut(kept) !== 0 || !written) throw new Error("native-kv: could not write " + bad);
    },
    close: (): void => {
      if (old >= 0) shut(old);
      shut(file);
      old = -1;
      file = -1;
    },
  };
}
