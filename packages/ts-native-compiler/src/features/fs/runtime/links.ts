/** fs.symlink, fs.readlink, fs.link and fs.realpath. */
import { __ntsc_fs_error, __ntsc_fs_path } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";
import { __ntsc_fs_os_link, __ntsc_fs_os_link_error, __ntsc_fs_os_readlink, __ntsc_fs_os_realpath, __ntsc_fs_os_symlink } from "./links-os.ts";

type __NtscFsDone = (error: Error | null) => void;
type __NtscFsText = (error: Error | null, text?: string) => void;

/** `type` counts only in Windows, where a link is to a file or to a folder. */
function __ntsc_fs_symlinkSync(targetArg: unknown, pathArg: unknown, type?: string | null): void {
  const target = __ntsc_fs_path(targetArg, "target"), path = __ntsc_fs_path(pathArg, "path");
  const result = __ntsc_fs_os_symlink(target, path, type === undefined ? null : type);
  if (result < 0) throw __ntsc_fs_error(result, "symlink", target, path);
}

function __ntsc_fs_symlink(target: unknown, path: unknown, type: string | null | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof type === "function" ? type : __ntsc_fs_callback(type, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_symlinkSync(target, path, typeof type === "function" ? null : type);
    return (): void => { done(null); };
  }, done);
}

function __ntsc_fs_linkSync(fromArg: unknown, toArg: unknown): void {
  const from = __ntsc_fs_path(fromArg, "existingPath"), to = __ntsc_fs_path(toArg, "newPath"), result = __ntsc_fs_os_link(from, to);
  if (result < 0) throw __ntsc_fs_error(result, "link", from, to);
}

function __ntsc_fs_link(from: unknown, to: unknown, callback: __NtscFsDone): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_linkSync(from, to);
    return (): void => { done(null); };
  }, done);
}

function __ntsc_fs_readlinkSync(pathArg: unknown): string {
  const path = __ntsc_fs_path(pathArg, "path"), target = __ntsc_fs_os_readlink(path), error = __ntsc_fs_os_link_error();
  if (error < 0) throw __ntsc_fs_error(error, "readlink", path, undefined);
  return target;
}

function __ntsc_fs_readlink(path: unknown, callback: __NtscFsText): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    const target = __ntsc_fs_readlinkSync(path);
    return (): void => { done(null, target); };
  }, done);
}

/** The path as the system knows it: Node's realpathSync.native. */
function __ntsc_fs_realpathSync(pathArg: unknown): string {
  const path = __ntsc_fs_path(pathArg, "path"), whole = __ntsc_fs_os_realpath(path === "" ? "." : path), error = __ntsc_fs_os_link_error();
  if (error < 0) throw __ntsc_fs_error(error, "realpath", path, undefined);
  return whole;
}

function __ntsc_fs_realpath(path: unknown, callback: __NtscFsText): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    const whole = __ntsc_fs_realpathSync(path);
    return (): void => { done(null, whole); };
  }, done);
}

export {
  __ntsc_fs_link as link, __ntsc_fs_linkSync as linkSync, __ntsc_fs_readlink as readlink, __ntsc_fs_readlinkSync as readlinkSync,
  __ntsc_fs_realpath as realpath, __ntsc_fs_realpathSync as realpathSync, __ntsc_fs_symlink as symlink, __ntsc_fs_symlinkSync as symlinkSync,
  __ntsc_fs_link, __ntsc_fs_linkSync, __ntsc_fs_readlink, __ntsc_fs_readlinkSync, __ntsc_fs_realpath, __ntsc_fs_realpathSync, __ntsc_fs_symlink, __ntsc_fs_symlinkSync,
};
