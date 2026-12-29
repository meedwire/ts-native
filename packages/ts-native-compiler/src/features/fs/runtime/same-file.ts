/** Whether two paths, or the links themselves without `follow`, are one file: the same number on the same disk. */
import { __ntsc_fs_os_stat } from "./fs-os.ts";

export function __ntsc_fs_same_file(one: string, other: string, follow: boolean): boolean {
  const left = __ntsc_fs_os_stat(one, follow, -1), right = __ntsc_fs_os_stat(other, follow, -1);
  return left.length > 1 && right.length > 1 && left[0] === right[0] && left[7] === right[7];
}
