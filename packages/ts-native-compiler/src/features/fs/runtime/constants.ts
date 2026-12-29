/** fs.constants. A file of its own: only who names it carries the table. */
import {
  __NTSC_FS_O_APPEND, __NTSC_FS_O_CREAT, __NTSC_FS_O_EXCL, __NTSC_FS_O_RDONLY, __NTSC_FS_O_RDWR, __NTSC_FS_O_SYNC, __NTSC_FS_O_TRUNC, __NTSC_FS_O_WRONLY,
} from "./fs-os.ts";

const __ntsc_fs_constants = {
  F_OK: 0,
  R_OK: 4,
  W_OK: 2,
  X_OK: 1,
  O_RDONLY: __NTSC_FS_O_RDONLY,
  O_WRONLY: __NTSC_FS_O_WRONLY,
  O_RDWR: __NTSC_FS_O_RDWR,
  O_CREAT: __NTSC_FS_O_CREAT,
  O_EXCL: __NTSC_FS_O_EXCL,
  O_TRUNC: __NTSC_FS_O_TRUNC,
  O_APPEND: __NTSC_FS_O_APPEND,
  O_SYNC: __NTSC_FS_O_SYNC,
  COPYFILE_EXCL: 1,
  COPYFILE_FICLONE: 2,
  COPYFILE_FICLONE_FORCE: 4,
  S_IFMT: 61440,
  S_IFREG: 32768,
  S_IFDIR: 16384,
  S_IFLNK: 40960,
  // POSIX permission bits: the same values on Darwin and Linux (measured with a C probe on both).
  S_IRWXU: 448,
  S_IRUSR: 256,
  S_IWUSR: 128,
  S_IXUSR: 64,
  S_IRWXG: 56,
  S_IRGRP: 32,
  S_IWGRP: 16,
  S_IXGRP: 8,
  S_IRWXO: 7,
  S_IROTH: 4,
  S_IWOTH: 2,
  S_IXOTH: 1,
};

export { __ntsc_fs_constants as constants, __ntsc_fs_constants };
