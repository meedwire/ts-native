/**
 * native:fs fallback: a target without a validated system layer gets the
 * same names, and every operation throws.
 */
export const __NTSC_FS_O_RDONLY = 0;
export const __NTSC_FS_O_WRONLY = 1;
export const __NTSC_FS_O_RDWR = 2;
export const __NTSC_FS_O_APPEND = 0;
export const __NTSC_FS_O_CREAT = 0;
export const __NTSC_FS_O_TRUNC = 0;
export const __NTSC_FS_O_EXCL = 0;
export const __NTSC_FS_O_SYNC = 0;
export const __NTSC_FS_O_CLOEXEC = 0;
export const __NTSC_FS_ENOENT = 2;
export const __NTSC_FS_EEXIST = 17;
export const __NTSC_FS_ENOTDIR = 20;
export const __NTSC_FS_EISDIR = 21;

function __ntsc_fs_os_unsupported(): never {
  throw new Error("native:fs: operação de sistema não implementada nesta plataforma");
}

export function __ntsc_fs_os_errno(): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_errno_code(_errno: number): string {
  return "EIO";
}

export function __ntsc_fs_os_open(_path: string, _flags: number, _mode: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_close(_fd: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_read(_fd: number, _max: number, _position: number): string {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_read_result(): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_write(_fd: number, _bytes: string, _position: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_ftruncate(_fd: number, _length: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_fsync(_fd: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_stat(_path: string, _follow: boolean, _fd: number): number[] {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_mkdir(_path: string, _mode: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_chmod(_path: string, _mode: number): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_rmdir(_path: string): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_unlink(_path: string): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_rename(_from: string, _to: string): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_dir_error(): number {
  return __ntsc_fs_os_unsupported();
}

export function __ntsc_fs_os_readdir(_path: string): string[] {
  return __ntsc_fs_os_unsupported();
}
