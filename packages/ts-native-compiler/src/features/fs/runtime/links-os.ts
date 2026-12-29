/** Links and whole paths, the same calls on every POSIX system. */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_fs_os_errno } from "./fs-os.ts";

const __ntsc_fs_posix_links = foreign.lib("c");
const __ntsc_fs_posix_malloc = __ntsc_fs_posix_links.fn<(size: usize) => ptr>("malloc");
const __ntsc_fs_posix_free = __ntsc_fs_posix_links.fn<(address: ptr) => void>("free");
const __ntsc_fs_posix_readlink = __ntsc_fs_posix_links.fn<(path: utf8, into: ptr, size: usize) => isize>("readlink");
const __ntsc_fs_posix_symlink = __ntsc_fs_posix_links.fn<(target: utf8, path: utf8) => i32>("symlink");
const __ntsc_fs_posix_link = __ntsc_fs_posix_links.fn<(from: utf8, to: utf8) => i32>("link");
const __ntsc_fs_posix_realpath = __ntsc_fs_posix_links.fn<(path: utf8, into: ptr) => ptr>("realpath");

/** PATH_MAX of Linux; that of Darwin is 1024. */
const __NTSC_FS_PATH_ROOM = 4096;

let __ntsc_fs_posix_link_error = 0;

/** The negative errno of the last `__ntsc_fs_os_readlink` or `__ntsc_fs_os_realpath`, 0 after a success. */
export function __ntsc_fs_os_link_error(): number {
  return __ntsc_fs_posix_link_error;
}

export function __ntsc_fs_os_readlink(path: string): string {
  const room = __ntsc_fs_posix_malloc(__NTSC_FS_PATH_ROOM), count = __ntsc_fs_posix_readlink(path, room, __NTSC_FS_PATH_ROOM);
  __ntsc_fs_posix_link_error = count < 0 ? -__ntsc_fs_os_errno() : 0;
  const target = count > 0 ? __ntsc_string_from_bytes_native(mem.addr(room), count) : "";
  __ntsc_fs_posix_free(room);
  return target;
}

export function __ntsc_fs_os_realpath(path: string): string {
  const room = __ntsc_fs_posix_malloc(__NTSC_FS_PATH_ROOM);
  let whole = "";
  if (mem.addr(__ntsc_fs_posix_realpath(path, room)) === 0) __ntsc_fs_posix_link_error = -__ntsc_fs_os_errno();
  else {
    __ntsc_fs_posix_link_error = 0;
    let length = 0;
    while (mem.readU8(room, length) !== 0) length += 1;
    whole = __ntsc_string_from_bytes_native(mem.addr(room), length);
  }
  __ntsc_fs_posix_free(room);
  return whole;
}

export function __ntsc_fs_os_symlink(target: string, path: string, _type: string | null): number {
  return __ntsc_fs_posix_symlink(target, path) < 0 ? -__ntsc_fs_os_errno() : 0;
}

export function __ntsc_fs_os_link(from: string, to: string): number {
  return __ntsc_fs_posix_link(from, to) < 0 ? -__ntsc_fs_os_errno() : 0;
}
