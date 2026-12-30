// Windows, by kernel32. The lock is the way of opening: the file is shared for reading only, so a second writer, of this process or of another,
// is refused by the system. A file that is open cannot have another put over its name, so `replace` lets it go for that moment, and when another
// program takes it just then, the next write takes it back.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { withWide } from "@meedwire/native-win32/text";
import type { Disk } from "./disk-contract.ts";

export type { Disk } from "./disk-contract.ts";

const kernel = foreign.lib("kernel32");
const create = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const seek = kernel.fn<(file: ptr, offset: isize, at: ptr, from: u32) => i32>("SetFilePointerEx");
const end = kernel.fn<(file: ptr) => i32>("SetEndOfFile");
const take = kernel.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const give = kernel.fn<(file: ptr, from: ptr, bytes: u32, gone: ptr, later: ptr) => i32>("WriteFile");
const flush = kernel.fn<(file: ptr) => i32>("FlushFileBuffers");
const shut = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const move = kernel.fn<(from: ptr, to: ptr, flags: u32) => i32>("MoveFileExW");
const drop = kernel.fn<(path: ptr) => i32>("DeleteFileW");
const lastError = kernel.fn<() => u32>("GetLastError");

// GENERIC_READ | GENERIC_WRITE, written whole: the `|` of the language would make it negative.
const BOTH = 0xc0000000, SHARE_READ = 1, CREATE_ALWAYS = 2, OPEN_EXISTING = 3, OPEN_ALWAYS = 4, NORMAL = 0x80, FROM_START = 0, FROM_END = 2;
const REPLACE_THROUGH = 1 | 8, NONE = 0xffffffff, SHARING_VIOLATION = 32;

export function diskAt(path: string): Disk {
  // Where the system says how much it did, or where the file ends.
  const answer = new Uint8Array(8);

  function opened(name: string, how: number): number {
    return withWide(name, (at: number): number => {
      const file = mem.addr(create(at, BOTH, SHARE_READ, 0, how, NORMAL, 0));
      // INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
      if (file > 0 && file < NONE) return file;
      const code = lastError();
      if (code === SHARING_VIOLATION) throw new Error("native-kv: " + name + " is already open, here or in another process");
      throw new Error("native-kv: could not open " + name + " (" + code + ")");
    });
  }
  function to(file: number, offset: number): boolean { return seek(file, offset, 0, FROM_START) !== 0; }
  function writeAll(file: number, bytes: Uint8Array): boolean {
    let done = 0;
    while (done < bytes.length) {
      if (give(file, mem.addr(mem.bytes(bytes)) + done, bytes.length - done, mem.bytes(answer), 0) === 0) return false;
      const gone = mem.readU32(mem.bytes(answer));
      if (gone === 0) return false;
      done += gone;
    }
    return true;
  }
  function discard(name: string): void { withWide(name, (at: number): void => { drop(at); }); }
  /** A file of its own with only `bytes`, in the disk. */
  function writeWhole(name: string, bytes: Uint8Array): void {
    const file = opened(name, CREATE_ALWAYS);
    const written = writeAll(file, bytes) && flush(file) !== 0;
    if (shut(file) !== 0 && written) return;
    // Half a copy would keep a full disk full.
    discard(name);
    throw new Error("native-kv: could not write " + name);
  }
  function cutAt(file: number, length: number): boolean { return to(file, length) && end(file) !== 0; }

  /** Where the file ends. A handle that does not say it is let go. */
  function endOf(file: number): number {
    if (seek(file, 0, mem.bytes(answer), FROM_END) !== 0) return mem.readUsize(mem.bytes(answer));
    shut(file);
    throw new Error("native-kv: could not measure " + path);
  }

  let file = opened(path, OPEN_ALWAYS), size = endOf(file), broken = false;

  /** The handle, taken again when a `replace` could not. The file has to end where it was left: if not, another process wrote in it meanwhile. */
  function held(): number {
    if (file !== 0) return file;
    const again = opened(path, OPEN_EXISTING);
    if (endOf(again) !== size) {
      shut(again);
      throw new Error("native-kv: " + path + " was changed by another process while it was not held");
    }
    file = again;
    return file;
  }

  return {
    read: (): Uint8Array | undefined => {
      // The lock needs a file, so an empty one stands for none.
      if (size === 0) return undefined;
      if (!to(file, 0)) throw new Error("native-kv: could not read " + path);
      const bytes = new Uint8Array(size);
      let done = 0;
      while (done < bytes.length) {
        if (take(file, mem.addr(mem.bytes(bytes)) + done, bytes.length - done, mem.bytes(answer), 0) === 0 || mem.readU32(mem.bytes(answer)) === 0) {
          throw new Error("native-kv: could not read " + path);
        }
        done += mem.readU32(mem.bytes(answer));
      }
      return bytes;
    },
    append: (bytes: Uint8Array): void => {
      if (broken) throw new Error("native-kv: " + path + " has a part of a write at its end, which could not be cut");
      const handle = held();
      if (to(handle, size) && writeAll(handle, bytes)) {
        size += bytes.length;
        return;
      }
      broken = !cutAt(handle, size);
      throw new Error("native-kv: could not write " + path);
    },
    cut: (length: number): void => {
      if (length >= size) return;
      if (!cutAt(held(), length)) throw new Error("native-kv: could not cut " + path);
      size = length;
    },
    replace: (bytes: Uint8Array): void => {
      // What another process wrote while the file was not held is not to be replaced.
      held();
      const beside = path + ".new";
      writeWhole(beside, bytes);
      shut(file);
      file = 0;
      const moved = withWide(beside, (from: number): boolean => withWide(path, (into: number): boolean => move(from, into, REPLACE_THROUGH) !== 0));
      if (moved) size = bytes.length;
      else discard(beside);
      // A move that was done stays done when the file cannot be taken back just now: the next write tries again, and says why if it cannot.
      try { held(); } catch {}
      if (!moved) throw new Error("native-kv: could not replace " + path);
    },
    sync: (): void => {
      if (flush(held()) === 0) throw new Error("native-kv: could not sync " + path);
    },
    keepBad: (bytes: Uint8Array): void => writeWhole(path + ".bad", bytes),
    close: (): void => {
      if (file !== 0) shut(file);
      file = 0;
    },
  };
}
