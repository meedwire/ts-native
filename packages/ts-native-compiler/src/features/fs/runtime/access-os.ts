/** access(2), the same on every POSIX system. */
import { foreign } from "native:ffi";
import type { i32, utf8 } from "native:ffi";
import { __ntsc_fs_os_errno } from "./fs-os.ts";

const __ntsc_fs_posix_access = foreign.lib("c").fn<(path: utf8, mode: i32) => i32>("access");

export function __ntsc_fs_os_access(path: string, mode: number): number {
  return __ntsc_fs_posix_access(path, mode) < 0 ? -__ntsc_fs_os_errno() : 0;
}
