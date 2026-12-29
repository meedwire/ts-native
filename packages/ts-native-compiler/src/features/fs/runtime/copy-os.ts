/** Copies the bytes and the permissions of a file, as libuv does in POSIX. Returns 0 or a negative errno. */
import {
  __NTSC_FS_EISDIR, __NTSC_FS_O_CREAT, __NTSC_FS_O_EXCL, __NTSC_FS_O_RDONLY, __NTSC_FS_O_WRONLY, __ntsc_fs_os_chmod, __ntsc_fs_os_close, __ntsc_fs_os_ftruncate,
  __ntsc_fs_os_open, __ntsc_fs_os_read, __ntsc_fs_os_read_result, __ntsc_fs_os_stat, __ntsc_fs_os_unlink, __ntsc_fs_os_write,
} from "./fs-os.ts";

const __NTSC_FS_COPY_CHUNK = 262144;

function __ntsc_fs_copy_bytes(source: number, target: number): number {
  while (true) {
    let bytes = __ntsc_fs_os_read(source, __NTSC_FS_COPY_CHUNK, -1);
    const count = __ntsc_fs_os_read_result();
    if (count <= 0) return count;
    while (bytes.byteLength > 0) {
      const written = __ntsc_fs_os_write(target, bytes, -1);
      if (written < 0) return written;
      bytes = bytes.byteSlice(written);
    }
  }
}

export function __ntsc_fs_os_copy(from: string, to: string, alone: boolean): number {
  const source = __ntsc_fs_os_open(from, __NTSC_FS_O_RDONLY, 0);
  if (source < 0) return source;
  const about = __ntsc_fs_os_stat("", true, source);
  // 61440 is S_IFMT and 16384 a directory.
  let result = about.length === 1 ? about[0]! : (about[1]! & 61440) === 16384 ? -__NTSC_FS_EISDIR : 0;
  if (result === 0) {
    const mode = about[1]! & 4095;
    const target = __ntsc_fs_os_open(to, __NTSC_FS_O_WRONLY | __NTSC_FS_O_CREAT | (alone ? __NTSC_FS_O_EXCL : 0), mode);
    if (target < 0) result = target;
    else {
      const there = __ntsc_fs_os_stat("", true, target);
      // A file over itself is already the copy; to cut it would lose it.
      const same = there.length > 1 && there[0] === about[0] && there[7] === about[7];
      if (!same) {
        result = __ntsc_fs_os_ftruncate(target, 0);
        if (result === 0) result = __ntsc_fs_copy_bytes(source, target);
        if (result === 0) result = __ntsc_fs_os_chmod(to, mode);
      }
      const closed = __ntsc_fs_os_close(target);
      if (result === 0) result = closed;
      if (result < 0) __ntsc_fs_os_unlink(to);
    }
  }
  __ntsc_fs_os_close(source);
  return result;
}
