/**
 * native:fs system calls on Linux (glibc and musl). Each call returns its result, or a negative
 * errno (the platform's own number; `__ntsc_fs_os_errno_code` names it).
 * Layouts MEASURED on arm64 Linux (Alpine/musl, Mi 12 Lite, 2026-12-11) with a C probe: struct stat
 * is the generic 128-byte layout, struct dirent has d_name at 19 on every Linux architecture.
 * The x86_64 struct stat is different and has NOT been validated: `__ntsc_fs_os_stat` refuses it.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_fs_errno_address } from "./errno.ts";

const __ntsc_fs_linux = foreign.lib("c");
const __ntsc_fs_linux_malloc = __ntsc_fs_linux.fn<(size: usize) => ptr>("malloc");
const __ntsc_fs_linux_free = __ntsc_fs_linux.fn<(address: ptr) => void>("free");
// open(2) is variadic, but on Linux arm64 variadic arguments travel in registers like the fixed ones.
const __ntsc_fs_linux_open = __ntsc_fs_linux.fn<(path: utf8, flags: i32, mode: i32) => i32>("open");
const __ntsc_fs_linux_close = __ntsc_fs_linux.fn<(fd: i32) => i32>("close");
const __ntsc_fs_linux_read = __ntsc_fs_linux.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
const __ntsc_fs_linux_pread = __ntsc_fs_linux.fn<(fd: i32, buffer: ptr, size: usize, offset: isize) => isize>("pread");
const __ntsc_fs_linux_write = __ntsc_fs_linux.fn<(fd: i32, text: utf8, size: usize) => isize>("write");
const __ntsc_fs_linux_pwrite = __ntsc_fs_linux.fn<(fd: i32, text: utf8, size: usize, offset: isize) => isize>("pwrite");
const __ntsc_fs_linux_ftruncate = __ntsc_fs_linux.fn<(fd: i32, length: isize) => i32>("ftruncate");
const __ntsc_fs_linux_fsync = __ntsc_fs_linux.fn<(fd: i32) => i32>("fsync");
const __ntsc_fs_linux_stat = __ntsc_fs_linux.fn<(path: utf8, buffer: ptr) => i32>("stat");
const __ntsc_fs_linux_lstat = __ntsc_fs_linux.fn<(path: utf8, buffer: ptr) => i32>("lstat");
const __ntsc_fs_linux_fstat = __ntsc_fs_linux.fn<(fd: i32, buffer: ptr) => i32>("fstat");
const __ntsc_fs_linux_mkdir = __ntsc_fs_linux.fn<(path: utf8, mode: i32) => i32>("mkdir");
const __ntsc_fs_linux_chmod = __ntsc_fs_linux.fn<(path: utf8, mode: i32) => i32>("chmod");
const __ntsc_fs_linux_rmdir = __ntsc_fs_linux.fn<(path: utf8) => i32>("rmdir");
const __ntsc_fs_linux_unlink = __ntsc_fs_linux.fn<(path: utf8) => i32>("unlink");
const __ntsc_fs_linux_rename = __ntsc_fs_linux.fn<(from: utf8, to: utf8) => i32>("rename");
const __ntsc_fs_linux_opendir = __ntsc_fs_linux.fn<(path: utf8) => ptr>("opendir");
const __ntsc_fs_linux_readdir = __ntsc_fs_linux.fn<(dir: ptr) => ptr>("readdir");
const __ntsc_fs_linux_closedir = __ntsc_fs_linux.fn<(dir: ptr) => i32>("closedir");
const __ntsc_fs_linux_uname = __ntsc_fs_linux.fn<(name: ptr) => i32>("uname");

export const __NTSC_FS_O_RDONLY = 0;
export const __NTSC_FS_O_WRONLY = 1;
export const __NTSC_FS_O_RDWR = 2;
export const __NTSC_FS_O_APPEND = 1024;
export const __NTSC_FS_O_CREAT = 64;
export const __NTSC_FS_O_TRUNC = 512;
export const __NTSC_FS_O_EXCL = 128;
export const __NTSC_FS_O_SYNC = 1052672;
export const __NTSC_FS_O_CLOEXEC = 524288;
export const __NTSC_FS_ENOENT = 2;
export const __NTSC_FS_EEXIST = 17;
export const __NTSC_FS_ENOTDIR = 20;
export const __NTSC_FS_EISDIR = 21;

/** The errno of the last call of this thread that failed. */
export function __ntsc_fs_os_errno(): number {
  return mem.readI32(__ntsc_fs_errno_address(), 0);
}

function __ntsc_fs_linux_result(value: number): number {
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
  if (errno === 36) return "ENAMETOOLONG";
  if (errno === 39) return "ENOTEMPTY";
  if (errno === 40) return "ELOOP";
  return "EIO";
}

export function __ntsc_fs_os_open(path: string, flags: number, mode: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_open(path, flags + __NTSC_FS_O_CLOEXEC, mode));
}

export function __ntsc_fs_os_close(fd: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_close(fd));
}

let __ntsc_fs_linux_read_result = 0;

/** Up to `max` bytes as a byte string (at `position`, or the file offset when -1). */
export function __ntsc_fs_os_read(fd: number, max: number, position: number): string {
  const buffer = __ntsc_fs_linux_malloc(max > 0 ? max : 1);
  const count = position >= 0 ? __ntsc_fs_linux_pread(fd, buffer, max, position) : __ntsc_fs_linux_read(fd, buffer, max);
  __ntsc_fs_linux_read_result = __ntsc_fs_linux_result(count);
  const text = count > 0 ? __ntsc_string_from_bytes_native(mem.addr(buffer), count) : "";
  __ntsc_fs_linux_free(buffer);
  return text;
}

/** Bytes read by the last `__ntsc_fs_os_read` (0 at end of file), or a negative errno. */
export function __ntsc_fs_os_read_result(): number {
  return __ntsc_fs_linux_read_result;
}

export function __ntsc_fs_os_write(fd: number, bytes: string, position: number): number {
  const count = position >= 0 ? __ntsc_fs_linux_pwrite(fd, bytes, bytes.byteLength, position) : __ntsc_fs_linux_write(fd, bytes, bytes.byteLength);
  return __ntsc_fs_linux_result(count);
}

export function __ntsc_fs_os_ftruncate(fd: number, length: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_ftruncate(fd, length));
}

export function __ntsc_fs_os_fsync(fd: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_fsync(fd));
}

function __ntsc_fs_linux_time_ms(buffer: ptr, offset: number): number {
  return mem.readUsize(buffer, offset) * 1000 + mem.readUsize(buffer, offset + 8) / 1000000;
}

let __ntsc_fs_linux_arm64 = -1;

/** True on aarch64 (utsname: six 65-byte fields; machine is the fifth). The only layout of struct stat proven so far. */
function __ntsc_fs_linux_is_arm64(): boolean {
  if (__ntsc_fs_linux_arm64 >= 0) return __ntsc_fs_linux_arm64 === 1;
  const name = __ntsc_fs_linux_malloc(6 * 65 + 8);
  let arm64 = false;
  if (__ntsc_fs_linux_uname(name) === 0) arm64 = __ntsc_string_from_bytes_native(mem.addr(name) + 4 * 65, 7) === "aarch64";
  __ntsc_fs_linux_free(name);
  __ntsc_fs_linux_arm64 = arm64 ? 1 : 0;
  return arm64;
}

/**
 * stat (`fd` < 0 and `follow`), lstat (`fd` < 0, not `follow`) or fstat:
 * [dev, mode, nlink, uid, gid, rdev, blksize, ino, size, blocks, atimeMs,
 * mtimeMs, ctimeMs, birthtimeMs], or [-errno].
 */
export function __ntsc_fs_os_stat(path: string, follow: boolean, fd: number): number[] {
  if (!__ntsc_fs_linux_is_arm64()) throw new Error("native:fs: o layout de struct stat so foi validado em arm64 Linux");
  // struct stat (arm64, 128 bytes): dev 0 (u64), ino 8, mode 16 (u32), nlink 20 (u32), uid 24, gid 28,
  // rdev 32 (u64), size 48, blksize 56 (i32), blocks 64, atime 72, mtime 88, ctime 104 (sec + nsec each).
  // Linux keeps no birth time in stat: the ctime stands in for it, as Node does without statx.
  const buffer = __ntsc_fs_linux_malloc(144);
  const status = fd >= 0 ? __ntsc_fs_linux_fstat(fd, buffer) : follow ? __ntsc_fs_linux_stat(path, buffer) : __ntsc_fs_linux_lstat(path, buffer);
  const out: number[] = [];
  if (status < 0) {
    __ntsc_array_push_native(out, -__ntsc_fs_os_errno());
  } else {
    __ntsc_array_push_native(out, mem.readUsize(buffer, 0));
    __ntsc_array_push_native(out, mem.readU32(buffer, 16));
    __ntsc_array_push_native(out, mem.readU32(buffer, 20));
    __ntsc_array_push_native(out, mem.readU32(buffer, 24));
    __ntsc_array_push_native(out, mem.readU32(buffer, 28));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 32));
    __ntsc_array_push_native(out, mem.readI32(buffer, 56));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 8));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 48));
    __ntsc_array_push_native(out, mem.readUsize(buffer, 64));
    __ntsc_array_push_native(out, __ntsc_fs_linux_time_ms(buffer, 72));
    __ntsc_array_push_native(out, __ntsc_fs_linux_time_ms(buffer, 88));
    __ntsc_array_push_native(out, __ntsc_fs_linux_time_ms(buffer, 104));
    __ntsc_array_push_native(out, __ntsc_fs_linux_time_ms(buffer, 104));
  }
  __ntsc_fs_linux_free(buffer);
  return out;
}

export function __ntsc_fs_os_mkdir(path: string, mode: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_mkdir(path, mode));
}

export function __ntsc_fs_os_chmod(path: string, mode: number): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_chmod(path, mode));
}

export function __ntsc_fs_os_rmdir(path: string): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_rmdir(path));
}

export function __ntsc_fs_os_unlink(path: string): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_unlink(path));
}

export function __ntsc_fs_os_rename(from: string, to: string): number {
  return __ntsc_fs_linux_result(__ntsc_fs_linux_rename(from, to));
}

let __ntsc_fs_linux_dir_error = 0;

/** The negative errno of the last failed `__ntsc_fs_os_readdir`, 0 after a success. */
export function __ntsc_fs_os_dir_error(): number {
  return __ntsc_fs_linux_dir_error;
}

/** Where d_name sits in struct dirent: 19 (ino 8, off 8, reclen 2, type 1), measured on arm64; the same on x86_64. */
const __ntsc_fs_linux_name_offset = 19;

/** The entry names of a directory, without "." and "..", in directory order; [] with `__ntsc_fs_os_dir_error` set on failure. */
export function __ntsc_fs_os_readdir(path: string): string[] {
  const names: string[] = [];
  __ntsc_fs_linux_dir_error = 0;
  const dir = __ntsc_fs_linux_opendir(path);
  if (mem.addr(dir) === 0) {
    __ntsc_fs_linux_dir_error = -__ntsc_fs_os_errno();
    return names;
  }
  const offset = __ntsc_fs_linux_name_offset;
  while (true) {
    const entry = __ntsc_fs_linux_readdir(dir);
    if (mem.addr(entry) === 0) break;
    let length = 0;
    while (mem.readU8(entry, offset + length) !== 0) length += 1;
    const entryName = __ntsc_string_from_bytes_native(mem.addr(entry) + offset, length);
    if (entryName !== "." && entryName !== "..") __ntsc_array_push_native(names, entryName);
  }
  __ntsc_fs_linux_closedir(dir);
  return names;
}
