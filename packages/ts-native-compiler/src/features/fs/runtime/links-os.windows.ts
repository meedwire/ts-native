/** Links and whole paths in Windows, over kernel32, with the answers of libuv. */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_fs_os_errno, __ntsc_fs_os_stat, __ntsc_fs_win_free, __ntsc_fs_win_path } from "./fs-os.windows.ts";

const __ntsc_fs_win_links = foreign.lib("c");
const __ntsc_fs_win_links_malloc = __ntsc_fs_win_links.fn<(size: usize) => ptr>("malloc");
const __ntsc_fs_win_links_open = __ntsc_fs_win_links.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const __ntsc_fs_win_links_close = __ntsc_fs_win_links.fn<(file: ptr) => i32>("CloseHandle");
const __ntsc_fs_win_links_ask = __ntsc_fs_win_links.fn<(file: ptr, code: u32, from: ptr, size: u32, into: ptr, room: u32, got: ptr, where: ptr) => i32>("DeviceIoControl");
const __ntsc_fs_win_links_name = __ntsc_fs_win_links.fn<(file: ptr, into: ptr, room: u32, flags: u32) => u32>("GetFinalPathNameByHandleW");
const __ntsc_fs_win_links_narrow = __ntsc_fs_win_links.fn<(page: u32, flags: u32, from: ptr, count: i32, to: ptr, room: i32, other: ptr, used: ptr) => i32>("WideCharToMultiByte");
const __ntsc_fs_win_links_symbolic = __ntsc_fs_win_links.fn<(path: ptr, target: ptr, flags: u32) => i32>("CreateSymbolicLinkW");
const __ntsc_fs_win_links_hard = __ntsc_fs_win_links.fn<(path: ptr, target: ptr, security: ptr) => i32>("CreateHardLinkW");

/** Bytes of the largest reparse point, and units of the longest path. */
const __NTSC_FS_WIN_LINK_ROOM = 16384;
const __NTSC_FS_WIN_PATH_UNITS = 32768;

let __ntsc_fs_win_link_error = 0;

/** The negative errno of the last `__ntsc_fs_os_readlink` or `__ntsc_fs_os_realpath`, 0 after a success. */
export function __ntsc_fs_os_link_error(): number {
  return __ntsc_fs_win_link_error;
}

/** Opens the path only to ask about it; 0 when it does not open, with the error kept. */
function __ntsc_fs_win_links_ready(path: string, flags: number): number {
  const wide = __ntsc_fs_win_path(path, ""), file = mem.addr(__ntsc_fs_win_links_open(wide, 0, 7, 0, 3, flags, 0));
  const opened = file > 0 && file < 4294967295;
  __ntsc_fs_win_link_error = opened ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(wide);
  return opened ? file : 0;
}

/** `units` of UTF-16 at `from` as text, without what the system puts before a whole path. */
function __ntsc_fs_win_links_text(from: number, units: number): string {
  const room = mem.addr(__ntsc_fs_win_links_malloc(units * 3 + 1));
  const count = units > 0 ? __ntsc_fs_win_links_narrow(65001, 0, from, units, room, units * 3, 0, 0) : 0;
  const text: string = count > 0 ? __ntsc_string_from_bytes_native(room, count) : "";
  __ntsc_fs_win_free(room);
  const before = text.byteSlice(0, 4);
  if (before !== "\\??\\" && before !== "\\\\?\\") return text;
  return text.byteSlice(4, 8) === "UNC\\" ? "\\\\" + text.byteSlice(8) : text.byteSlice(4);
}

export function __ntsc_fs_os_readlink(path: string): string {
  // FILE_FLAG_BACKUP_SEMANTICS and FILE_FLAG_OPEN_REPARSE_POINT
  const file = __ntsc_fs_win_links_ready(path, 35651584);
  if (file === 0) return "";
  // REPARSE_DATA_BUFFER at 8: the tag, then at 8 where the name starts and its bytes; the names start at 20 in a link and at 16 in a junction.
  const block = mem.addr(__ntsc_fs_win_links_malloc(__NTSC_FS_WIN_LINK_ROOM + 8));
  let target = "";
  // FSCTL_GET_REPARSE_POINT. What is not a link is EINVAL, as in POSIX.
  if (__ntsc_fs_win_links_ask(file, 589992, 0, 0, block + 8, __NTSC_FS_WIN_LINK_ROOM, block, 0) === 0) __ntsc_fs_win_link_error = -4071;
  else {
    const tag = mem.readU32(block, 8);
    if (tag !== 2684354572 && tag !== 2684354563) __ntsc_fs_win_link_error = -4071;
    else target = __ntsc_fs_win_links_text(block + 8 + (tag === 2684354572 ? 20 : 16) + mem.readU16(block, 16), mem.readU16(block, 18) / 2);
  }
  __ntsc_fs_win_free(block);
  __ntsc_fs_win_links_close(file);
  return target;
}

export function __ntsc_fs_os_realpath(path: string): string {
  const file = __ntsc_fs_win_links_ready(path, 33554432);
  if (file === 0) return "";
  const block = mem.addr(__ntsc_fs_win_links_malloc(__NTSC_FS_WIN_PATH_UNITS * 2));
  const units = __ntsc_fs_win_links_name(file, block, __NTSC_FS_WIN_PATH_UNITS, 0);
  if (units === 0 || units >= __NTSC_FS_WIN_PATH_UNITS) __ntsc_fs_win_link_error = units === 0 ? -__ntsc_fs_os_errno() : -4064;
  const whole = __ntsc_fs_win_link_error === 0 ? __ntsc_fs_win_links_text(block, units) : "";
  __ntsc_fs_win_free(block);
  __ntsc_fs_win_links_close(file);
  return whole;
}

function __ntsc_fs_win_is_whole(path: string): boolean {
  const first = path.byteLength > 0 ? path.byteAt(0) : 0;
  return first === 47 || first === 92 || (path.byteLength > 1 && path.byteAt(1) === 58);
}

/** Without a type, the link is to a folder when there is one at the target, which counts from where the link is. */
export function __ntsc_fs_os_symlink(target: string, path: string, type: string | null): number {
  let folder = type === "dir";
  if (type === null) {
    const about = __ntsc_fs_os_stat(__ntsc_fs_win_is_whole(target) ? target : path + "/../" + target, true, -1);
    folder = about.length > 1 && (about[1]! & 61440) === 16384;
  }
  // Slashes in a target are not read as Windows reads them in a path.
  let there = "", from = 0;
  for (let at = 0; at < target.byteLength; at += 1) {
    if (target.byteAt(at) !== 47) continue;
    there = there + target.byteSlice(from, at) + "\\";
    from = at + 1;
  }
  const wide = __ntsc_fs_win_path(path, ""), wanted = __ntsc_fs_win_path(there + target.byteSlice(from), "");
  // SYMBOLIC_LINK_FLAG_ALLOW_UNPRIVILEGED_CREATE. The answer is a BOOLEAN, of one byte.
  const result = (__ntsc_fs_win_links_symbolic(wide, wanted, folder ? 3 : 2) & 255) !== 0 ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(wide);
  __ntsc_fs_win_free(wanted);
  return result;
}

export function __ntsc_fs_os_link(from: string, to: string): number {
  const before = __ntsc_fs_win_path(from, ""), after = __ntsc_fs_win_path(to, "");
  const result = __ntsc_fs_win_links_hard(after, before, 0) !== 0 ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(before);
  __ntsc_fs_win_free(after);
  return result;
}
