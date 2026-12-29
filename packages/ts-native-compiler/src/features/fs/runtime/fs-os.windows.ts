/**
 * native:fs system calls on Windows, over kernel32, with what libuv makes of them: its error numbers, its modes and its
 * O_* values are the ones Node shows there. A descriptor is the HANDLE itself (0, 1 and 2 are the standard ones), a path
 * may have either slash, and files are opened as POSIX does: who has one open does not stop others from renaming it or
 * taking it away.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_fs_win = foreign.lib("c");
const __ntsc_fs_win_malloc = __ntsc_fs_win.fn<(size: usize) => ptr>("malloc");
export const __ntsc_fs_win_free = __ntsc_fs_win.fn<(address: ptr) => void>("free");
const __ntsc_fs_win_error = __ntsc_fs_win.fn<() => u32>("GetLastError");
const __ntsc_fs_win_widen = __ntsc_fs_win.fn<(page: u32, flags: u32, from: utf8, count: i32, to: ptr, room: i32) => i32>("MultiByteToWideChar");
const __ntsc_fs_win_narrow = __ntsc_fs_win.fn<(page: u32, flags: u32, from: ptr, count: i32, to: ptr, room: i32, other: ptr, used: ptr) => i32>("WideCharToMultiByte");
const __ntsc_fs_win_standard = __ntsc_fs_win.fn<(which: i32) => ptr>("GetStdHandle");
const __ntsc_fs_win_create = __ntsc_fs_win.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const __ntsc_fs_win_close = __ntsc_fs_win.fn<(file: ptr) => i32>("CloseHandle");
const __ntsc_fs_win_read = __ntsc_fs_win.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, where: ptr) => i32>("ReadFile");
const __ntsc_fs_win_write = __ntsc_fs_win.fn<(file: ptr, from: utf8, bytes: u32, gone: ptr, where: ptr) => i32>("WriteFile");
const __ntsc_fs_win_seek = __ntsc_fs_win.fn<(file: ptr, by: isize, now: ptr, from: u32) => i32>("SetFilePointerEx");
const __ntsc_fs_win_set = __ntsc_fs_win.fn<(file: ptr, kind: i32, from: ptr, size: u32) => i32>("SetFileInformationByHandle");
const __ntsc_fs_win_flush = __ntsc_fs_win.fn<(file: ptr) => i32>("FlushFileBuffers");
const __ntsc_fs_win_kind = __ntsc_fs_win.fn<(file: ptr) => u32>("GetFileType");
const __ntsc_fs_win_about = __ntsc_fs_win.fn<(file: ptr, into: ptr) => i32>("GetFileInformationByHandle");
const __ntsc_fs_win_about_more = __ntsc_fs_win.fn<(file: ptr, kind: i32, into: ptr, size: u32) => i32>("GetFileInformationByHandleEx");
const __ntsc_fs_win_attributes = __ntsc_fs_win.fn<(path: ptr) => u32>("GetFileAttributesW");
const __ntsc_fs_win_set_attributes = __ntsc_fs_win.fn<(path: ptr, attributes: u32) => i32>("SetFileAttributesW");
const __ntsc_fs_win_mkdir = __ntsc_fs_win.fn<(path: ptr, security: ptr) => i32>("CreateDirectoryW");
const __ntsc_fs_win_rmdir = __ntsc_fs_win.fn<(path: ptr) => i32>("RemoveDirectoryW");
const __ntsc_fs_win_unlink = __ntsc_fs_win.fn<(path: ptr) => i32>("DeleteFileW");
const __ntsc_fs_win_move = __ntsc_fs_win.fn<(from: ptr, to: ptr, flags: u32) => i32>("MoveFileExW");
const __ntsc_fs_win_units = __ntsc_fs_win.fn<(text: ptr) => i32>("lstrlenW");
const __ntsc_fs_win_first = __ntsc_fs_win.fn<(path: ptr, into: ptr) => ptr>("FindFirstFileW");
const __ntsc_fs_win_next = __ntsc_fs_win.fn<(search: ptr, into: ptr) => i32>("FindNextFileW");
const __ntsc_fs_win_end = __ntsc_fs_win.fn<(search: ptr) => i32>("FindClose");

export const __NTSC_FS_O_RDONLY = 0;
export const __NTSC_FS_O_WRONLY = 1;
export const __NTSC_FS_O_RDWR = 2;
export const __NTSC_FS_O_APPEND = 8;
export const __NTSC_FS_O_CREAT = 256;
export const __NTSC_FS_O_TRUNC = 512;
export const __NTSC_FS_O_EXCL = 1024;
export const __NTSC_FS_O_SYNC = 134217728;
/** A handle is not inherited unless it is asked for. */
export const __NTSC_FS_O_CLOEXEC = 0;
export const __NTSC_FS_ENOENT = 4058;
export const __NTSC_FS_EEXIST = 4075;
export const __NTSC_FS_ENOTDIR = 4052;
export const __NTSC_FS_EISDIR = 4068;

const __NTSC_FS_WIN_UTF8 = 65001;
const __NTSC_FS_WIN_NO_FILE = 4294967295;
const __NTSC_FS_WIN_READONLY = 1;
const __NTSC_FS_WIN_DIRECTORY = 16;
/** A path of this many bytes may pass MAX_PATH, which only the `\\?\` form does. */
const __NTSC_FS_WIN_LONG = 240;

export function __ntsc_fs_os_errno_code(errno: number): string {
  if (errno === 4036) return "EFBIG";
  if (errno === 4037) return "EXDEV";
  if (errno === 4043) return "EROFS";
  if (errno === 4047) return "EPIPE";
  if (errno === 4048) return "EPERM";
  if (errno === 4051) return "ENOTEMPTY";
  if (errno === 4052) return "ENOTDIR";
  if (errno === 4055) return "ENOSPC";
  if (errno === 4057) return "ENOMEM";
  if (errno === 4058) return "ENOENT";
  if (errno === 4064) return "ENAMETOOLONG";
  if (errno === 4066) return "EMFILE";
  if (errno === 4067) return "ELOOP";
  if (errno === 4068) return "EISDIR";
  if (errno === 4071) return "EINVAL";
  if (errno === 4075) return "EEXIST";
  if (errno === 4082) return "EBUSY";
  if (errno === 4083) return "EBADF";
  if (errno === 4092) return "EACCES";
  return "EIO";
}

/** The errno of the last call that failed, as uv_translate_sys_error gives it. Asked right after the call. */
export function __ntsc_fs_os_errno(): number {
  const error = __ntsc_fs_win_error();
  if (error === 1) return 4068;
  if (error === 2 || error === 3 || error === 15 || error === 53 || error === 67 || error === 123 || error === 161 || error === 267) return 4058;
  if (error === 4) return 4066;
  if (error === 5 || error === 1314) return 4048;
  if (error === 6) return 4083;
  if (error === 8 || error === 14 || error === 1450) return 4057;
  if (error === 17) return 4037;
  if (error === 19) return 4043;
  if (error === 32 || error === 33 || error === 170 || error === 303) return 4082;
  if (error === 39 || error === 112 || error === 1295) return 4055;
  if (error === 80 || error === 183) return 4075;
  if (error === 87 || error === 122 || error === 131) return 4071;
  if (error === 145) return 4051;
  if (error === 206 || error === 111) return 4064;
  if (error === 109 || error === 232 || error === 233) return 4047;
  if (error === 1920 || error === 998) return 4092;
  if (error === 1921) return 4067;
  return 4070;
}

/** The path as the system takes it, for the caller to free. `more` goes after it. */
export function __ntsc_fs_win_path(path: string, more: string): number {
  let text = path;
  if (path.byteLength >= __NTSC_FS_WIN_LONG && path.byteAt(1) === 58) {
    // No one puts the slashes right after `\\?\`.
    text = "\\\\?\\";
    let from = 0;
    for (let at = 0; at < path.byteLength; at += 1) {
      if (path.byteAt(at) !== 47) continue;
      text = text + path.byteSlice(from, at) + "\\";
      from = at + 1;
    }
    text = text + path.byteSlice(from, path.byteLength);
  }
  text = text + more;
  const units = text.byteLength + 1;
  const wide = mem.addr(__ntsc_fs_win_malloc(units * 2));
  __ntsc_fs_win_widen(__NTSC_FS_WIN_UTF8, 0, text, -1, wide, units);
  return wide;
}

function __ntsc_fs_win_handle(fd: number): number {
  return fd > 2 ? fd : mem.addr(__ntsc_fs_win_standard(-10 - fd));
}

export function __ntsc_fs_os_open(path: string, flags: number, mode: number): number {
  const way = flags & 3, create = (flags & __NTSC_FS_O_CREAT) !== 0, cut = (flags & __NTSC_FS_O_TRUNC) !== 0, alone = (flags & __NTSC_FS_O_EXCL) !== 0;
  // FILE_GENERIC_READ and FILE_GENERIC_WRITE; to append is to write without FILE_WRITE_DATA, and with FILE_APPEND_DATA.
  let access = way === 0 ? 1179785 : way === 1 ? 1179926 : 1180063;
  if ((flags & __NTSC_FS_O_APPEND) !== 0) access -= 2;
  // CREATE_NEW, CREATE_ALWAYS, OPEN_ALWAYS, TRUNCATE_EXISTING, OPEN_EXISTING
  const how = create ? (alone ? 1 : cut ? 2 : 4) : cut ? 5 : 3;
  // FILE_FLAG_BACKUP_SEMANTICS opens a directory too.
  let about = 33554432 + (create && (mode & 128) === 0 ? __NTSC_FS_WIN_READONLY : 128);
  if ((flags & __NTSC_FS_O_SYNC) !== 0) about += 2147483648;
  const wide = __ntsc_fs_win_path(path, "");
  const file = mem.addr(__ntsc_fs_win_create(wide, access, 7, 0, how, about, 0));
  let result = file;
  if (file <= 0 || file >= __NTSC_FS_WIN_NO_FILE) {
    result = -__ntsc_fs_os_errno();
    const there = way !== 0 && (result === -4048 || result === -__NTSC_FS_EEXIST) ? __ntsc_fs_win_attributes(wide) : __NTSC_FS_WIN_NO_FILE;
    if (there !== __NTSC_FS_WIN_NO_FILE && (there & __NTSC_FS_WIN_DIRECTORY) !== 0 && !alone) result = -__NTSC_FS_EISDIR;
  }
  __ntsc_fs_win_free(wide);
  return result;
}

export function __ntsc_fs_os_close(fd: number): number {
  return __ntsc_fs_win_close(__ntsc_fs_win_handle(fd)) !== 0 ? 0 : -__ntsc_fs_os_errno();
}

let __ntsc_fs_win_read_result = 0;

/**
 * Fills `block` for a call at `position`: OVERLAPPED at 8 and, at 40, where the file was. A call with a position moves the
 * place of the file, and in POSIX it does not: `__ntsc_fs_win_back` puts it back.
 */
function __ntsc_fs_win_at(file: number, block: number, position: number): number {
  if (position < 0) return 0;
  mem.writeUsize(block, 40, 0);
  __ntsc_fs_win_seek(file, 0, block + 40, 1);
  mem.writeUsize(block, 8, 0);
  mem.writeUsize(block, 16, 0);
  mem.writeUsize(block, 24, position);
  mem.writeUsize(block, 32, 0);
  return block + 8;
}
function __ntsc_fs_win_back(file: number, block: number, position: number): void {
  if (position >= 0) __ntsc_fs_win_seek(file, mem.readUsize(block, 40), 0, 0);
}

/** Up to `max` bytes as a byte string (at `position`, or the file offset when -1). */
export function __ntsc_fs_os_read(fd: number, max: number, position: number): string {
  const file = __ntsc_fs_win_handle(fd);
  const block = mem.addr(__ntsc_fs_win_malloc(48));
  const buffer = mem.addr(__ntsc_fs_win_malloc(max > 0 ? max : 1));
  mem.writeU32(block, 0, 0);
  const done = __ntsc_fs_win_read(file, buffer, max, block, __ntsc_fs_win_at(file, block, position)) !== 0;
  // The end of a file read at a position (38) and a pipe whose writer went away (109) are the end.
  const error = done ? 0 : __ntsc_fs_win_error();
  const failed = done || error === 38 || error === 109 ? 0 : __ntsc_fs_os_errno();
  const count = done ? mem.readU32(block, 0) : 0;
  __ntsc_fs_win_back(file, block, position);
  __ntsc_fs_win_read_result = failed !== 0 ? -failed : count;
  const text = count > 0 ? __ntsc_string_from_bytes_native(buffer, count) : "";
  __ntsc_fs_win_free(buffer);
  __ntsc_fs_win_free(block);
  return text;
}

/** Bytes read by the last `__ntsc_fs_os_read` (0 at end of file), or a negative errno. */
export function __ntsc_fs_os_read_result(): number {
  return __ntsc_fs_win_read_result;
}

export function __ntsc_fs_os_write(fd: number, bytes: string, position: number): number {
  const file = __ntsc_fs_win_handle(fd);
  const block = mem.addr(__ntsc_fs_win_malloc(48));
  mem.writeU32(block, 0, 0);
  const done = __ntsc_fs_win_write(file, bytes, bytes.byteLength, block, __ntsc_fs_win_at(file, block, position)) !== 0;
  const result = done ? mem.readU32(block, 0) : -__ntsc_fs_os_errno();
  __ntsc_fs_win_back(file, block, position);
  __ntsc_fs_win_free(block);
  // A handle that may not write.
  return result === -4048 ? -4083 : result;
}

export function __ntsc_fs_os_ftruncate(fd: number, length: number): number {
  const block = mem.addr(__ntsc_fs_win_malloc(8));
  mem.writeUsize(block, 0, length);
  // FileEndOfFileInfo
  const result = __ntsc_fs_win_set(__ntsc_fs_win_handle(fd), 6, block, 8) !== 0 ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(block);
  return result;
}

export function __ntsc_fs_os_fsync(fd: number): number {
  return __ntsc_fs_win_flush(__ntsc_fs_win_handle(fd)) !== 0 ? 0 : -__ntsc_fs_os_errno();
}

/** A FILETIME (100 ns since 1601) as milliseconds since 1970. */
function __ntsc_fs_win_time_ms(block: number, offset: number): number {
  return (mem.readU32(block, offset + 4) * 4294967296 + mem.readU32(block, offset)) / 10000 - 11644473600000;
}

function __ntsc_fs_win_stat_of(file: number, follow: boolean): number[] {
  const out: number[] = [];
  const kind = __ntsc_fs_win_kind(file);
  if (kind === 2 || kind === 3) {
    // A console or the null device, and a pipe: all they have is what they are.
    __ntsc_array_push_native(out, 0);
    __ntsc_array_push_native(out, (kind === 2 ? 8192 : 4096) + 438);
    __ntsc_array_push_native(out, 1);
    for (let index = 3; index < 14; index += 1) __ntsc_array_push_native(out, 0);
    return out;
  }
  // BY_HANDLE_FILE_INFORMATION at 0 (52 bytes), FILE_BASIC_INFO at 56, FILE_STANDARD_INFO at 96, FILE_ATTRIBUTE_TAG_INFO at 120.
  const block = mem.addr(__ntsc_fs_win_malloc(136));
  if (__ntsc_fs_win_about(file, block) === 0 || __ntsc_fs_win_about_more(file, 0, block + 56, 40) === 0 || __ntsc_fs_win_about_more(file, 1, block + 96, 24) === 0) {
    __ntsc_array_push_native(out, -__ntsc_fs_os_errno());
  } else {
    const attributes = mem.readU32(block, 0);
    let mode = (attributes & __NTSC_FS_WIN_READONLY) !== 0 ? 292 : 438;
    let link = false;
    if (!follow && (attributes & 1024) !== 0 && __ntsc_fs_win_about_more(file, 9, block + 120, 8) !== 0) {
      // Links and junctions; any other reparse point (a file of OneDrive) is the file.
      const tag = mem.readU32(block, 124);
      link = tag === 2684354572 || tag === 2684354563;
    }
    mode += link ? 40960 : (attributes & __NTSC_FS_WIN_DIRECTORY) !== 0 ? 16384 : 32768;
    __ntsc_array_push_native(out, mem.readU32(block, 28));
    __ntsc_array_push_native(out, mode);
    __ntsc_array_push_native(out, mem.readU32(block, 40));
    __ntsc_array_push_native(out, 0);
    __ntsc_array_push_native(out, 0);
    __ntsc_array_push_native(out, 0);
    __ntsc_array_push_native(out, 4096);
    __ntsc_array_push_native(out, mem.readU32(block, 44) * 4294967296 + mem.readU32(block, 48));
    __ntsc_array_push_native(out, mem.readU32(block, 32) * 4294967296 + mem.readU32(block, 36));
    __ntsc_array_push_native(out, mem.readUsize(block, 96) / 512);
    __ntsc_array_push_native(out, __ntsc_fs_win_time_ms(block, 64));
    __ntsc_array_push_native(out, __ntsc_fs_win_time_ms(block, 72));
    __ntsc_array_push_native(out, __ntsc_fs_win_time_ms(block, 80));
    __ntsc_array_push_native(out, __ntsc_fs_win_time_ms(block, 56));
  }
  __ntsc_fs_win_free(block);
  return out;
}

/**
 * stat (`fd` < 0 and `follow`), lstat (`fd` < 0, not `follow`) or fstat:
 * [dev, mode, nlink, uid, gid, rdev, blksize, ino, size, blocks, atimeMs,
 * mtimeMs, ctimeMs, birthtimeMs], or [-errno].
 */
export function __ntsc_fs_os_stat(path: string, follow: boolean, fd: number): number[] {
  if (fd >= 0) return __ntsc_fs_win_stat_of(__ntsc_fs_win_handle(fd), true);
  const wide = __ntsc_fs_win_path(path, "");
  // FILE_READ_ATTRIBUTES: a file that others keep for themselves answers too. FILE_FLAG_OPEN_REPARSE_POINT is the link itself.
  const file = mem.addr(__ntsc_fs_win_create(wide, 128, 7, 0, 3, follow ? 33554432 : 35651584, 0));
  const failed = file <= 0 || file >= __NTSC_FS_WIN_NO_FILE ? -__ntsc_fs_os_errno() : 0;
  __ntsc_fs_win_free(wide);
  if (failed !== 0) {
    const out: number[] = [];
    __ntsc_array_push_native(out, failed);
    return out;
  }
  const out = __ntsc_fs_win_stat_of(file, follow);
  __ntsc_fs_win_close(file);
  return out;
}

export function __ntsc_fs_os_mkdir(path: string, _mode: number): number {
  const wide = __ntsc_fs_win_path(path, "");
  let result = __ntsc_fs_win_mkdir(wide, 0) !== 0 ? 0 : -__ntsc_fs_os_errno();
  // `C:` and `C:/` are there, and the answer is that access is denied.
  if (result === -4048 && __ntsc_fs_win_attributes(wide) !== __NTSC_FS_WIN_NO_FILE) result = -__NTSC_FS_EEXIST;
  __ntsc_fs_win_free(wide);
  return result;
}

/** Windows has one thing of a mode: whether the file can be written. */
export function __ntsc_fs_os_chmod(path: string, mode: number): number {
  const wide = __ntsc_fs_win_path(path, "");
  const before = __ntsc_fs_win_attributes(wide);
  let result = before === __NTSC_FS_WIN_NO_FILE ? -__ntsc_fs_os_errno() : 0;
  if (result === 0) {
    const rest = before - (before & __NTSC_FS_WIN_READONLY);
    if (__ntsc_fs_win_set_attributes(wide, (mode & 128) === 0 ? rest + __NTSC_FS_WIN_READONLY : rest) === 0) result = -__ntsc_fs_os_errno();
  }
  __ntsc_fs_win_free(wide);
  return result;
}

export function __ntsc_fs_os_rmdir(path: string): number {
  const wide = __ntsc_fs_win_path(path, "");
  let result = 0;
  if (__ntsc_fs_win_rmdir(wide) === 0) {
    const file = __ntsc_fs_win_error() === 267;
    result = file ? -__NTSC_FS_ENOTDIR : -__ntsc_fs_os_errno();
  }
  __ntsc_fs_win_free(wide);
  return result;
}

export function __ntsc_fs_os_unlink(path: string): number {
  const wide = __ntsc_fs_win_path(path, "");
  let result = __ntsc_fs_win_unlink(wide) !== 0 ? 0 : -__ntsc_fs_os_errno();
  if (result === -4048) {
    const there = __ntsc_fs_win_attributes(wide);
    if (there !== __NTSC_FS_WIN_NO_FILE && (there & __NTSC_FS_WIN_DIRECTORY) !== 0) {
      // A link to a directory goes as one, and leaves what it points to.
      if ((there & 1024) !== 0) result = __ntsc_fs_win_rmdir(wide) !== 0 ? 0 : -__ntsc_fs_os_errno();
    } else if (there !== __NTSC_FS_WIN_NO_FILE && (there & __NTSC_FS_WIN_READONLY) !== 0) {
      __ntsc_fs_win_set_attributes(wide, there - __NTSC_FS_WIN_READONLY);
      if (__ntsc_fs_win_unlink(wide) !== 0) result = 0;
      else __ntsc_fs_win_set_attributes(wide, there);
    }
  }
  __ntsc_fs_win_free(wide);
  return result;
}

/** Takes the place of a file that somebody has open too, as POSIX does. False where the disk does not do it (FAT, a network), or for any error. */
function __ntsc_fs_win_replace(before: number, after: number): boolean {
  // DELETE and SYNCHRONIZE; of a link, the link.
  const file = mem.addr(__ntsc_fs_win_create(before, 1114112, 7, 0, 3, 35651584, 0));
  if (file <= 0 || file >= __NTSC_FS_WIN_NO_FILE) return false;
  // FILE_RENAME_INFO: flags at 0, the folder at 8, the bytes of the name at 16, the name at 20.
  const bytes = __ntsc_fs_win_units(after) * 2;
  const block = mem.addr(__ntsc_fs_win_malloc(24 + bytes));
  // Replace, with the semantics of POSIX.
  mem.writeUsize(block, 0, 3);
  mem.writeUsize(block, 8, 0);
  mem.writeU32(block, 16, bytes);
  mem.copy(block + 20, after, bytes + 2);
  // FileRenameInfoEx
  const done = __ntsc_fs_win_set(file, 22, block, 24 + bytes) !== 0;
  __ntsc_fs_win_free(block);
  __ntsc_fs_win_close(file);
  return done;
}

export function __ntsc_fs_os_rename(from: string, to: string): number {
  const before = __ntsc_fs_win_path(from, ""), after = __ntsc_fs_win_path(to, "");
  // MOVEFILE_REPLACE_EXISTING, which also says what is wrong.
  const result = __ntsc_fs_win_replace(before, after) || __ntsc_fs_win_move(before, after, 1) !== 0 ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(before);
  __ntsc_fs_win_free(after);
  return result;
}

let __ntsc_fs_win_dir_error = 0;

/** The negative errno of the last failed `__ntsc_fs_os_readdir`, 0 after a success. */
export function __ntsc_fs_os_dir_error(): number {
  return __ntsc_fs_win_dir_error;
}

/** The entry names of a directory, without "." and "..", in directory order; [] with `__ntsc_fs_os_dir_error` set on failure. */
export function __ntsc_fs_os_readdir(path: string): string[] {
  const names: string[] = [];
  __ntsc_fs_win_dir_error = 0;
  const wide = __ntsc_fs_win_path(path, "\\*");
  // WIN32_FIND_DATAW: 592 bytes, the name at 44 with up to 260 units; a unit is at most 3 bytes.
  const block = mem.addr(__ntsc_fs_win_malloc(592 + 800));
  const search = mem.addr(__ntsc_fs_win_first(wide, block));
  if (search <= 0 || search >= __NTSC_FS_WIN_NO_FILE) {
    const file = __ntsc_fs_win_error() === 267;
    __ntsc_fs_win_dir_error = file ? -__NTSC_FS_ENOTDIR : -__ntsc_fs_os_errno();
  } else {
    do {
      const count = __ntsc_fs_win_narrow(__NTSC_FS_WIN_UTF8, 0, block + 44, -1, block + 592, 800, 0, 0);
      const entryName = count > 1 ? __ntsc_string_from_bytes_native(block + 592, count - 1) : "";
      if (entryName !== "" && entryName !== "." && entryName !== "..") __ntsc_array_push_native(names, entryName);
    } while (__ntsc_fs_win_next(search, block) !== 0);
    __ntsc_fs_win_end(search);
  }
  __ntsc_fs_win_free(block);
  __ntsc_fs_win_free(wide);
  return names;
}
