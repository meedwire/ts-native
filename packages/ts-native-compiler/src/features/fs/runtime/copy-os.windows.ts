/** CopyFileW, which also keeps the date and the attributes. Returns 0 or a negative errno. */
import { foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";
import { __NTSC_FS_EISDIR, __ntsc_fs_os_errno, __ntsc_fs_os_stat, __ntsc_fs_win_free, __ntsc_fs_win_path } from "./fs-os.windows.ts";
import { __ntsc_fs_same_file } from "./same-file.windows.ts";

const __ntsc_fs_win_copy = foreign.lib("c").fn<(from: ptr, to: ptr, alone: i32) => i32>("CopyFileW");

export function __ntsc_fs_os_copy(from: string, to: string, alone: boolean): number {
  const about = __ntsc_fs_os_stat(from, true, -1);
  if (about.length === 1) return about[0]!;
  if ((about[1]! & 61440) === 16384) return -__NTSC_FS_EISDIR;
  if (!alone && __ntsc_fs_same_file(from, to, true)) return 0;
  const before = __ntsc_fs_win_path(from, ""), after = __ntsc_fs_win_path(to, "");
  const result = __ntsc_fs_win_copy(before, after, alone ? 1 : 0) !== 0 ? 0 : -__ntsc_fs_os_errno();
  __ntsc_fs_win_free(before);
  __ntsc_fs_win_free(after);
  return result;
}
