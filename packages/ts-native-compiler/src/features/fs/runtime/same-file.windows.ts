/** Whether two paths, or the links themselves without `follow`, are one file. The number of a file has 64 bits, more than a number of JavaScript keeps, so its halves are compared. */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_fs_win_free, __ntsc_fs_win_path } from "./fs-os.windows.ts";

const __ntsc_fs_win_same = foreign.lib("c");
const __ntsc_fs_win_same_malloc = __ntsc_fs_win_same.fn<(size: usize) => ptr>("malloc");
const __ntsc_fs_win_same_open = __ntsc_fs_win_same.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const __ntsc_fs_win_same_about = __ntsc_fs_win_same.fn<(file: ptr, into: ptr) => i32>("GetFileInformationByHandle");
const __ntsc_fs_win_same_close = __ntsc_fs_win_same.fn<(file: ptr) => i32>("CloseHandle");

/** Fills `block` with BY_HANDLE_FILE_INFORMATION; false when the path is not there. */
function __ntsc_fs_win_same_ask(path: string, follow: boolean, block: number): boolean {
  const wide = __ntsc_fs_win_path(path, "");
  // FILE_READ_ATTRIBUTES, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS and FILE_FLAG_OPEN_REPARSE_POINT
  const file = mem.addr(__ntsc_fs_win_same_open(wide, 128, 7, 0, 3, follow ? 33554432 : 35651584, 0));
  __ntsc_fs_win_free(wide);
  if (file <= 0 || file >= 4294967295) return false;
  const known = __ntsc_fs_win_same_about(file, block) !== 0;
  __ntsc_fs_win_same_close(file);
  return known;
}

export function __ntsc_fs_same_file(one: string, other: string, follow: boolean): boolean {
  const block = mem.addr(__ntsc_fs_win_same_malloc(112));
  // The disk at 28, the number at 44 and 48; the other file's at 56.
  const same = __ntsc_fs_win_same_ask(one, follow, block) && __ntsc_fs_win_same_ask(other, follow, block + 56) &&
    mem.readU32(block, 28) === mem.readU32(block, 84) && mem.readU32(block, 44) === mem.readU32(block, 100) && mem.readU32(block, 48) === mem.readU32(block, 104);
  __ntsc_fs_win_free(block);
  return same;
}
