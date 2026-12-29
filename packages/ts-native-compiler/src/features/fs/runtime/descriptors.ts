/** The callback forms of what is done to an open file: fs.read, fs.write, fs.fsync, fs.ftruncate, and fs.truncate. */
import { __ntsc_fs_fsyncSync, __ntsc_fs_ftruncateSync, __ntsc_fs_readSync, __ntsc_fs_truncateSync, __ntsc_fs_writeSync } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";

type __NtscFsDone = (error: Error | null) => void;
type __NtscFsRead = (error: Error | null, bytesRead?: number, buffer?: Uint8Array) => void;
type __NtscFsWritten = (error: Error | null, written?: number, data?: string | Uint8Array) => void;
interface __NtscFsPlace {
  offset?: number;
  length?: number;
  position?: number | null;
}

/** (fd, buffer, offset, length, position, callback), (fd, buffer, options, callback) or (fd, buffer, callback). */
function __ntsc_fs_read(
  fd: unknown, buffer: Uint8Array, offset: number | null | undefined | __NtscFsPlace | __NtscFsRead, length?: number | null | __NtscFsRead,
  position?: number | null, callback?: __NtscFsRead,
): void {
  const done = typeof offset === "function" ? offset : typeof length === "function" ? length : __ntsc_fs_callback(position, callback);
  __ntsc_fs_later((): (() => void) => {
    const count = typeof offset === "function" ? __ntsc_fs_readSync(fd, buffer)
      : typeof length === "function" ? __ntsc_fs_readSync(fd, buffer, offset)
      : __ntsc_fs_readSync(fd, buffer, offset, length, position);
    return (): void => { done(null, count, buffer); };
  }, (error): void => { done(error, 0, buffer); });
}

/** (fd, buffer, offset?, length?, position?, callback) or (fd, text, position?, encoding?, callback). */
function __ntsc_fs_write(
  fd: unknown, data: string | Uint8Array, first: number | null | undefined | __NtscFsWritten, second?: number | string | null | __NtscFsWritten,
  third?: number | null | __NtscFsWritten, callback?: __NtscFsWritten,
): void {
  const done = typeof first === "function" ? first : typeof second === "function" ? second : typeof third === "function" ? third : __ntsc_fs_callback(third, callback);
  __ntsc_fs_later((): (() => void) => {
    const count = typeof first === "function" ? __ntsc_fs_writeSync(fd, data)
      : typeof second === "function" ? __ntsc_fs_writeSync(fd, data, first)
      : __ntsc_fs_writeSync(fd, data, first, second, typeof third === "function" ? null : third);
    return (): void => { done(null, count, data); };
  }, (error): void => { done(error, 0, data); });
}

function __ntsc_fs_fsync(fd: unknown, callback: __NtscFsDone): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_fsyncSync(fd);
    return (): void => { done(null); };
  }, done);
}

function __ntsc_fs_ftruncate(fd: unknown, length: number | null | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof length === "function" ? length : __ntsc_fs_callback(length, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_ftruncateSync(fd, typeof length === "function" ? 0 : length);
    return (): void => { done(null); };
  }, done);
}

function __ntsc_fs_truncate(path: unknown, length: number | null | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof length === "function" ? length : __ntsc_fs_callback(length, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_truncateSync(path, typeof length === "function" ? 0 : length);
    return (): void => { done(null); };
  }, done);
}

export {
  __ntsc_fs_read as read, __ntsc_fs_write as write, __ntsc_fs_fsync as fsync, __ntsc_fs_ftruncate as ftruncate, __ntsc_fs_truncate as truncate,
  __ntsc_fs_read, __ntsc_fs_write, __ntsc_fs_fsync, __ntsc_fs_ftruncate, __ntsc_fs_truncate,
};
