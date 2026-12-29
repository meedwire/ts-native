/** What libuv makes of access in Windows: a file that is there can be read and run, and written unless it is marked read-only. */
import { foreign } from "native:ffi";
import type { ptr, u32 } from "native:ffi";
import { __ntsc_fs_os_errno, __ntsc_fs_win_free, __ntsc_fs_win_path } from "./fs-os.windows.ts";

const __ntsc_fs_win_access_attributes = foreign.lib("c").fn<(path: ptr) => u32>("GetFileAttributesW");

export function __ntsc_fs_os_access(path: string, mode: number): number {
  const wide = __ntsc_fs_win_path(path, "");
  const attributes = __ntsc_fs_win_access_attributes(wide);
  const missing = attributes === 4294967295 ? -__ntsc_fs_os_errno() : 0;
  __ntsc_fs_win_free(wide);
  if (missing !== 0) return missing;
  // FILE_ATTRIBUTE_READONLY says nothing of a directory. EPERM
  return (mode & 2) !== 0 && (attributes & 1) !== 0 && (attributes & 16) === 0 ? -4048 : 0;
}
