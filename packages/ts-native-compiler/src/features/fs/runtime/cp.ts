/** fs.cp: a file, a link or a whole folder. The rules and the errors are those of Node's lib/internal/fs/cp/cp.js. */
import { __ntsc_process_cwd } from "native:process";
import { __ntsc_fs_copyFileSync } from "./copy-file.ts";
import {
  __ntsc_fs_chmodSync, __ntsc_fs_error, __ntsc_fs_is_slash, __ntsc_fs_lstatSync, __ntsc_fs_mkdirSync, __ntsc_fs_parent, __ntsc_fs_path, __ntsc_fs_set, __ntsc_fs_statSync,
  __ntsc_fs_type_error, __ntsc_fs_unlinkSync,
} from "./index.ts";
import { __ntsc_fs_os_dir_error, __ntsc_fs_os_readdir } from "./fs-os.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";
import { __ntsc_fs_readlinkSync, __ntsc_fs_symlinkSync } from "./links.ts";
import { __ntsc_fs_same_file } from "./same-file.ts";

interface __NtscFsCopy {
  dereference?: boolean;
  errorOnExist?: boolean;
  filter?: (source: string, destination: string) => boolean;
  force?: boolean;
  mode?: number;
  recursive?: boolean;
  verbatimSymlinks?: boolean;
}

/** Node's SystemError: `head`, what the system would say and `why`. The numbers are the same in every system. */
function __ntsc_fs_cp_error(code: string, head: string, name: string, errno: number, why: string, path: string): Error {
  const error = new Error(head + ": cp returned " + name + " (" + why + ") " + path);
  __ntsc_fs_set(error, "name", "SystemError");
  __ntsc_fs_set(error, "code", code);
  __ntsc_fs_set(error, "errno", errno);
  __ntsc_fs_set(error, "syscall", "cp");
  __ntsc_fs_set(error, "path", path);
  return error;
}

function __ntsc_fs_is_whole(path: string): boolean {
  if (path === "") return false;
  // `C:` is whole only where `\` is a slash.
  return __ntsc_fs_is_slash(path.byteAt(0)) || (path.byteLength > 1 && path.byteAt(1) === 58 && __ntsc_fs_is_slash(92));
}

/** `path` from `folder`, whole and without `.`, `..` and doubled slashes. */
function __ntsc_fs_whole(folder: string, path: string): string {
  let text = path;
  if (!__ntsc_fs_is_whole(text)) text = folder + "/" + text;
  if (!__ntsc_fs_is_whole(text)) text = __ntsc_process_cwd() + "/" + text;
  const parts: string[] = [];
  let from = 0;
  for (let at = 0; at <= text.byteLength; at += 1) {
    if (at < text.byteLength && !__ntsc_fs_is_slash(text.byteAt(at))) continue;
    const part = text.byteSlice(from, at);
    from = at + 1;
    if (part === "..") parts.pop();
    else if (part !== "" && part !== ".") parts.push(part);
  }
  // A disk is the first part of its paths, and `\\server` starts with two slashes.
  const disk = !__ntsc_fs_is_slash(text.byteAt(0)), server = __ntsc_fs_is_slash(92) && text.byteLength > 1 && __ntsc_fs_is_slash(text.byteAt(0)) && __ntsc_fs_is_slash(text.byteAt(1));
  return (disk ? "" : server ? "//" : "/") + parts.join("/");
}

/** Whether `inner` is `folder` or under it, by the names alone; both are whole. */
function __ntsc_fs_is_under(folder: string, inner: string): boolean {
  const start = folder === "/" ? folder : folder + "/";
  return inner === folder || inner.byteSlice(0, start.byteLength) === start;
}

/** A folder copied to a place under itself would never end. Links on the way count: each parent of `to` is compared with it as a file. */
function __ntsc_fs_cp_not_inside(from: string, to: string): void {
  let inside = __ntsc_fs_is_under(__ntsc_fs_whole(".", from), __ntsc_fs_whole(".", to));
  let at = __ntsc_fs_whole(".", to), parent = __ntsc_fs_parent(at);
  while (!inside && parent !== at && parent !== ".") {
    inside = __ntsc_fs_same_file(from, parent, true);
    at = parent;
    parent = __ntsc_fs_parent(at);
  }
  if (inside) throw __ntsc_fs_cp_error("ERR_FS_CP_EINVAL", "Invalid src or dest", "EINVAL", 22, "cannot copy " + from + " to a subdirectory of self " + to, to);
}

function __ntsc_fs_cp_link(from: string, to: string, there: boolean, options: __NtscFsCopy): void {
  let target = __ntsc_fs_readlinkSync(from);
  if (options.verbatimSymlinks !== true && !__ntsc_fs_is_whole(target)) target = __ntsc_fs_whole(__ntsc_fs_parent(from), target);
  if (there && __ntsc_fs_lstatSync(to)!.isSymbolicLink()) {
    // Two links to one place are no harm: that is a second copy of the same folder, which Node's cp refuses and its cpSync does.
    const source = __ntsc_fs_whole(__ntsc_fs_parent(from), target), before = __ntsc_fs_whole(__ntsc_fs_parent(to), __ntsc_fs_readlinkSync(to));
    const apart = source !== before && __ntsc_fs_statSync(from)!.isDirectory();
    if (apart && __ntsc_fs_is_under(source, before)) {
      throw __ntsc_fs_cp_error("ERR_FS_CP_EINVAL", "Invalid src or dest", "EINVAL", 22, "cannot copy " + source + " to a subdirectory of self " + before, to);
    }
    if (apart && __ntsc_fs_is_under(before, source)) {
      throw __ntsc_fs_cp_error("ERR_FS_CP_SYMLINK_TO_SUBDIRECTORY", "Cannot overwrite symlink in subdirectory of self", "EINVAL", 22, "cannot overwrite " + before + " with " + source, to);
    }
    __ntsc_fs_unlinkSync(to);
  }
  // Over a file that is not a link, symlink itself says that it exists.
  __ntsc_fs_symlinkSync(target, to);
}

function __ntsc_fs_cp_folder(from: string, to: string, mode: number, there: boolean, options: __NtscFsCopy): void {
  if (there && options.errorOnExist === true && options.force === false) {
    throw __ntsc_fs_cp_error("ERR_FS_CP_EEXIST", "Target already exists", "EEXIST", 17, to + " already exists", to);
  }
  if (!there) __ntsc_fs_mkdirSync(to);
  const names = __ntsc_fs_os_readdir(from), error = __ntsc_fs_os_dir_error();
  if (error < 0) throw __ntsc_fs_error(error, "opendir", from, undefined);
  for (const name of names) __ntsc_fs_cp_item(from + "/" + name, to + "/" + name, false, options);
  if (!there) __ntsc_fs_chmodSync(to, mode & 4095);
}

function __ntsc_fs_cp_item(from: string, to: string, first: boolean, options: __NtscFsCopy): void {
  if (options.filter !== undefined && !options.filter(from, to)) return;
  const follow = options.dereference === true, quiet = { throwIfNoEntry: false };
  const source = follow ? __ntsc_fs_statSync(from)! : __ntsc_fs_lstatSync(from)!, there = follow ? __ntsc_fs_statSync(to, quiet) : __ntsc_fs_lstatSync(to, quiet);
  if (there !== undefined) {
    if (__ntsc_fs_same_file(from, to, follow)) throw __ntsc_fs_cp_error("ERR_FS_CP_EINVAL", "Invalid src or dest", "EINVAL", 22, "src and dest cannot be the same", to);
    if (source.isDirectory() && !there.isDirectory()) {
      throw __ntsc_fs_cp_error("ERR_FS_CP_DIR_TO_NON_DIR", "Cannot overwrite non-directory with directory", "EISDIR", 21, "cannot overwrite non-directory " + to + " with directory " + from, to);
    }
    if (!source.isDirectory() && there.isDirectory()) {
      throw __ntsc_fs_cp_error("ERR_FS_CP_NON_DIR_TO_DIR", "Cannot overwrite directory with non-directory", "ENOTDIR", 20, "cannot overwrite directory " + to + " with non-directory " + from, to);
    }
  }
  if (first) {
    if (source.isDirectory()) __ntsc_fs_cp_not_inside(from, to);
    __ntsc_fs_mkdirSync(__ntsc_fs_parent(to), { recursive: true });
  }
  if (source.isDirectory()) {
    if (options.recursive !== true) throw __ntsc_fs_cp_error("ERR_FS_EISDIR", "Path is a directory", "EISDIR", 21, from + " is a directory (not copied)", from);
    __ntsc_fs_cp_folder(from, to, source.mode, there !== undefined, options);
  } else if (source.isSymbolicLink()) {
    __ntsc_fs_cp_link(from, to, there !== undefined, options);
  } else if (source.isFile()) {
    if (there !== undefined) {
      if (options.force === false) {
        if (options.errorOnExist === true) throw __ntsc_fs_cp_error("ERR_FS_CP_EEXIST", "Target already exists", "EEXIST", 17, to + " already exists", to);
        return;
      }
      __ntsc_fs_unlinkSync(to);
    }
    __ntsc_fs_copyFileSync(from, to, options.mode);
  } else if (source.isSocket()) {
    throw __ntsc_fs_cp_error("ERR_FS_CP_SOCKET", "Cannot copy a socket file", "EINVAL", 22, "cannot copy a socket file: " + to, to);
  } else if (source.isFIFO()) {
    throw __ntsc_fs_cp_error("ERR_FS_CP_FIFO_PIPE", "Cannot copy a FIFO pipe", "EINVAL", 22, "cannot copy a FIFO pipe: " + to, to);
  } else {
    // Node reads a device to its end, which most do not have.
    throw __ntsc_fs_cp_error("ERR_FS_CP_UNKNOWN", "Cannot copy an unknown file type", "EINVAL", 22, "cannot copy an unknown file type: " + to, to);
  }
}

function __ntsc_fs_cpSync(fromArg: unknown, toArg: unknown, options: __NtscFsCopy = {}): void {
  const from = __ntsc_fs_path(fromArg, "src"), to = __ntsc_fs_path(toArg, "dest");
  if (options.dereference === true && options.verbatimSymlinks === true) {
    throw __ntsc_fs_type_error("ERR_INCOMPATIBLE_OPTION_PAIR", "Option \"dereference\" cannot be used in combination with option \"verbatimSymlinks\"");
  }
  __ntsc_fs_cp_item(from, to, true, options);
}

type __NtscFsDone = (error: Error | null) => void;

function __ntsc_fs_cp(from: unknown, to: unknown, options: __NtscFsCopy | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof options === "function" ? options : __ntsc_fs_callback(options, callback);
  __ntsc_fs_later((): (() => void) => {
    if (typeof options === "function") __ntsc_fs_cpSync(from, to);
    else __ntsc_fs_cpSync(from, to, options);
    return (): void => { done(null); };
  }, done);
}

export { __ntsc_fs_cp as cp, __ntsc_fs_cpSync as cpSync, __ntsc_fs_cp, __ntsc_fs_cpSync };
