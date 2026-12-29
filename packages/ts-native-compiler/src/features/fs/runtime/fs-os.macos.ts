/**
 * native:fs system calls on Darwin. Each call returns its result, or a negative
 * errno (the platform's own number; `__ntsc_fs_os_errno_code` names it).
 * stat64/lstat64/fstat64 have the 64-bit-inode layout on arm64 and x86_64 alike;
 * readdir's struct dirent differs by architecture (read from uname).
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_fs_darwin = foreign.lib("c");
const __ntsc_fs_darwin_errno_address = __ntsc_fs_darwin.fn<() => ptr>("___error");
const __ntsc_fs_darwin_malloc = __ntsc_fs_darwin.fn<(size: usize) => ptr>("malloc");
const __ntsc_fs_darwin_free = __ntsc_fs_darwin.fn<(address: ptr) => void>("free");
// open(2) is variadic: the mode goes where Apple arm64 puts variadic arguments.
const __ntsc_fs_darwin_open = __ntsc_fs_darwin.fn<(path: utf8, flags: i32, mode: i32) => i32>("open", { variadicFixedArity: 2 });
const __ntsc_fs_darwin_close = __ntsc_fs_darwin.fn<(fd: i32) => i32>("close");
const __ntsc_fs_darwin_read = __ntsc_fs_darwin.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
const __ntsc_fs_darwin_pread = __ntsc_fs_darwin.fn<(fd: i32, buffer: ptr, size: usize, offset: isize) => isize>("pread");
const __ntsc_fs_darwin_write = __ntsc_fs_darwin.fn<(fd: i32, text: utf8, size: usize) => isize>("write");
const __ntsc_fs_darwin_pwrite = __ntsc_fs_darwin.fn<(fd: i32, text: utf8, size: usize, offset: isize) => isize>("pwrite");
const __ntsc_fs_darwin_ftruncate = __ntsc_fs_darwin.fn<(fd: i32, length: isize) => i32>("ftruncate");
const __ntsc_fs_darwin_fsync = __ntsc_fs_darwin.fn<(fd: i32) => i32>("fsync");
const __ntsc_fs_darwin_stat = __ntsc_fs_darwin.fn<(path: utf8, buffer: ptr) => i32>("stat64");
const __ntsc_fs_darwin_lstat = __ntsc_fs_darwin.fn<(path: utf8, buffer: ptr) => i32>("lstat64");
const __ntsc_fs_darwin_fstat = __ntsc_fs_darwin.fn<(fd: i32, buffer: ptr) => i32>("fstat64");
const __ntsc_fs_darwin_mkdir = __ntsc_fs_darwin.fn<(path: utf8, mode: i32) => i32>("mkdir");
const __ntsc_fs_darwin_chmod = __ntsc_fs_darwin.fn<(path: utf8, mode: i32) => i32>("chmod");
const __ntsc_fs_darwin_rmdir = __ntsc_fs_darwin.fn<(path: utf8) => i32>("rmdir");
const __ntsc_fs_darwin_unlink = __ntsc_fs_darwin.fn<(path: utf8) => i32>("unlink");
const __ntsc_fs_darwin_rename = __ntsc_fs_darwin.fn<(from: utf8, to: utf8) => i32>("rename");
const __ntsc_fs_darwin_opendir = __ntsc_fs_darwin.fn<(path: utf8) => ptr>("opendir");
const __ntsc_fs_darwin_readdir = __ntsc_fs_darwin.fn<(dir: ptr) => ptr>("readdir");
const __ntsc_fs_darwin_closedir = __ntsc_fs_darwin.fn<(dir: ptr) => i32>("closedir");
const __ntsc_fs_darwin_uname = __ntsc_fs_darwin.fn<(name: ptr) => i32>("uname");

export const __NTSC_FS_O_RDONLY = 0;
export const __NTSC_FS_O_WRONLY = 1;
export const __NTSC_FS_O_RDWR = 2;
export const __NTSC_FS_O_APPEND = 8;
export const __NTSC_FS_O_CREAT = 512;
export const __NTSC_FS_O_TRUNC = 1024;
export const __NTSC_FS_O_EXCL = 2048;
export const __NTSC_FS_O_SYNC = 128;
export const __NTSC_FS_O_CLOEXEC = 16777216;
export const __NTSC_FS_ENOENT = 2;
export const __NTSC_FS_EEXIST = 17;
export const __NTSC_FS_ENOTDIR = 20;
export const __NTSC_FS_EISDIR = 21;

/** The errno of the last call of this thread that failed. */
export function __ntsc_fs_os_errno(): number {
  return mem.readI32(__ntsc_fs_darwin_errno_address(), 0);
}

function __ntsc_fs_darwin_result(value: number): number {
  return value < 0 ? -__ntsc_fs_os_errno() : value;
}

export function __ntsc_fs_os_errno_code(errno: number): string {
  if (errno === 1) return "EPERM";
  if (errno === 2) return "ENOENT";
  if (errno === 5) return "EIO";
  if (errno === 9) return "EBADF";
  if (errno === 12) return "ENOMEM";
  if (errno === 13) return "EACCES";
  if (errno === 16) return "EBUSY";
  if (errno === 17) return "EEXIST";
  if (errno === 18) return "EXDEV";
  if (errno === 20) return "ENOTDIR";
  if (errno === 21) return "EISDIR";
  if (errno === 22) return "EINVAL";
  if (errno === 23) return "ENFILE";
  if (errno === 24) return "EMFILE";
  if (errno === 27) return "EFBIG";
  if (errno === 28) return "ENOSPC";
  if (errno === 30) return "EROFS";
  if (errno === 62) return "ELOOP";
  if (errno === 63) return "ENAMETOOLONG";
  if (errno === 66) return "ENOTEMPTY";
  return "EIO";
}

export function __ntsc_fs_os_open(path: string, flags: number, mode: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_open(path, flags + __NTSC_FS_O_CLOEXEC, mode));
}

export function __ntsc_fs_os_close(fd: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_close(fd));
}

let __ntsc_fs_darwin_read_result = 0;

/** Up to `max` bytes as a byte string (at `position`, or the file offset when -1). */
export function __ntsc_fs_os_read(fd: number, max: number, position: number): string {
  const buffer = __ntsc_fs_darwin_malloc(max > 0 ? max : 1);
  const count = position >= 0 ? __ntsc_fs_darwin_pread(fd, buffer, max, position) : __ntsc_fs_darwin_read(fd, buffer, max);
  __ntsc_fs_darwin_read_result = __ntsc_fs_darwin_result(count);
  const text = count > 0 ? __ntsc_string_from_bytes_native(mem.addr(buffer), count) : "";
  __ntsc_fs_darwin_free(buffer);
  return text;
}

/** Bytes read by the last `__ntsc_fs_os_read` (0 at end of file), or a negative errno. */
export function __ntsc_fs_os_read_result(): number {
  return __ntsc_fs_darwin_read_result;
}

export function __ntsc_fs_os_write(fd: number, bytes: string, position: number): number {
  const count = position >= 0 ? __ntsc_fs_darwin_pwrite(fd, bytes, bytes.byteLength, position) : __ntsc_fs_darwin_write(fd, bytes, bytes.byteLength);
  return __ntsc_fs_darwin_result(count);
}

export function __ntsc_fs_os_ftruncate(fd: number, length: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_ftruncate(fd, length));
}

export function __ntsc_fs_os_fsync(fd: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_fsync(fd));
}

function __ntsc_fs_darwin_time_ms(buffer: ptr, offset: number): number {
  return mem.readUsize(buffer, offset) * 1000 + mem.readUsize(buffer, offset + 8) / 1000000;
}

/**
 * stat (`fd` < 0 and `follow`), lstat (`fd` < 0, not `follow`) or fstat:
 * [dev, mode, nlink, uid, gid, rdev, blksize, ino, size, blocks, atimeMs,
 * mtimeMs, ctimeMs, birthtimeMs], or [-errno].
 */
export function __ntsc_fs_os_stat(path: string, follow: boolean, fd: number): number[] {
  // struct stat64: dev 0, mode 4 (u16), nlink 6 (u16), ino 8, uid 16, gid 20,
  // rdev 24, atime 32, mtime 48, ctime 64, birthtime 80, size 96, blocks 104, blksize 112.
  const buffer = __ntsc_fs_darwin_malloc(144);
  const status = fd >= 0 ? __ntsc_fs_darwin_fstat(fd, buffer) : follow ? __ntsc_fs_darwin_stat(path, buffer) : __ntsc_fs_darwin_lstat(path, buffer);
  const out: number[] = [];
  if (status < 0) {
    __ntsc_array_push_native(out, -__ntsc_fs_os_errno());
  } else {
    __ntsc_array_push_native(out, mem.readI32(buffer, 0));
    __ntsc_array_push_native(out, mem.readU16(buffer, 4));
    __ntsc_array_push_native(out, mem.readU16(buffer, 6));
    __ntsc_array_push_native(out, mem.readU32(buffer, 16));
    __ntsc_array_push_native(out, mem.readU32(buffer, 20));
    __ntsc_array_push_native(out, mem.readI32(buffer, 24));
    __ntsc_array_push_native(out, mem.readI32(buffer, 112));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 8));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 96));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 104));
    __ntsc_array_push_native(out, __ntsc_fs_darwin_time_ms(buffer, 32));
    __ntsc_array_push_native(out, __ntsc_fs_darwin_time_ms(buffer, 48));
    __ntsc_array_push_native(out, __ntsc_fs_darwin_time_ms(buffer, 64));
    __ntsc_array_push_native(out, __ntsc_fs_darwin_time_ms(buffer, 80));
  }
  __ntsc_fs_darwin_free(buffer);
  return out;
}

export function __ntsc_fs_os_mkdir(path: string, mode: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_mkdir(path, mode));
}

export function __ntsc_fs_os_chmod(path: string, mode: number): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_chmod(path, mode));
}

export function __ntsc_fs_os_rmdir(path: string): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_rmdir(path));
}

export function __ntsc_fs_os_unlink(path: string): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_unlink(path));
}

export function __ntsc_fs_os_rename(from: string, to: string): number {
  return __ntsc_fs_darwin_result(__ntsc_fs_darwin_rename(from, to));
}

let __ntsc_fs_darwin_dirent_name = -1;
let __ntsc_fs_darwin_dir_error = 0;

/** The negative errno of the last failed `__ntsc_fs_os_readdir`, 0 after a success. */
export function __ntsc_fs_os_dir_error(): number {
  return __ntsc_fs_darwin_dir_error;
}

/** Where d_name sits: 21 in the 64-bit-inode dirent (arm64), 8 in the legacy one `readdir` has on x86_64. */
function __ntsc_fs_darwin_name_offset(): number {
  if (__ntsc_fs_darwin_dirent_name >= 0) return __ntsc_fs_darwin_dirent_name;
  // utsname: five 256-byte fields; machine is the last.
  const name = __ntsc_fs_darwin_malloc(5 * 256);
  let x86 = false;
  if (__ntsc_fs_darwin_uname(name) === 0) {
    const machine = __ntsc_string_from_bytes_native(mem.addr(name) + 4 * 256, 6);
    x86 = machine === "x86_64";
  }
  __ntsc_fs_darwin_free(name);
  __ntsc_fs_darwin_dirent_name = x86 ? 8 : 21;
  return __ntsc_fs_darwin_dirent_name;
}

/** The entry names of a directory, without "." and "..", in directory order; [] with `__ntsc_fs_os_dir_error` set on failure. */
export function __ntsc_fs_os_readdir(path: string): string[] {
  const names: string[] = [];
  __ntsc_fs_darwin_dir_error = 0;
  const dir = __ntsc_fs_darwin_opendir(path);
  if (mem.addr(dir) === 0) {
    __ntsc_fs_darwin_dir_error = -__ntsc_fs_os_errno();
    return names;
  }
  const offset = __ntsc_fs_darwin_name_offset();
  while (true) {
    const entry = __ntsc_fs_darwin_readdir(dir);
    if (mem.addr(entry) === 0) break;
    let length = 0;
    while (mem.readU8(entry, offset + length) !== 0) length += 1;
    const entryName = __ntsc_string_from_bytes_native(mem.addr(entry) + offset, length);
    if (entryName !== "." && entryName !== "..") __ntsc_array_push_native(names, entryName);
  }
  __ntsc_fs_darwin_closedir(dir);
  return names;
}
