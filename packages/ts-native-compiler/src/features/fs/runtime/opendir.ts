/**
 * fs.opendir and its Dir. The names of a folder are read whole when it is opened, and what each one is when its turn comes; with `recursive`, a folder
 * found on the way is opened after the names that were already waiting, as in Node.
 */
import { __ntsc_process_set_immediate } from "native:process";
import { __ntsc_fs_os_dir_error, __ntsc_fs_os_readdir, __ntsc_fs_os_stat } from "./fs-os.ts";
import { __ntsc_fs_Dirent, __ntsc_fs_error, __ntsc_fs_option, __ntsc_fs_path, __ntsc_fs_set } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";

type __NtscFsRead = (error: Error | null, entry?: __ntsc_fs_Dirent | null) => void;
type __NtscFsClosed = (error?: Error | null) => void;

function __ntsc_fs_dir_closed(): Error {
  const error = new Error("Directory handle was closed");
  __ntsc_fs_set(error, "code", "ERR_DIR_CLOSED");
  return error;
}

class __ntsc_fs_Dir {
  readonly path: string;
  __ntsc_recursive: boolean;
  __ntsc_closed: boolean;
  __ntsc_folder: string;
  __ntsc_names: string[];
  __ntsc_at: number;
  __ntsc_waiting: string[];

  constructor(path: string, recursive: boolean, names: string[]) {
    this.path = path;
    this.__ntsc_recursive = recursive;
    this.__ntsc_closed = false;
    this.__ntsc_folder = path;
    this.__ntsc_names = names;
    this.__ntsc_at = 0;
    this.__ntsc_waiting = [];
  }

  readSync(): __ntsc_fs_Dirent | null {
    if (this.__ntsc_closed) throw __ntsc_fs_dir_closed();
    while (this.__ntsc_at >= this.__ntsc_names.length) {
      const next = this.__ntsc_waiting.shift();
      if (next === undefined) return null;
      this.__ntsc_names = __ntsc_fs_dir_names(next, undefined);
      this.__ntsc_folder = next;
      this.__ntsc_at = 0;
    }
    const name = this.__ntsc_names[this.__ntsc_at]!, whole = this.__ntsc_folder + "/" + name;
    this.__ntsc_at += 1;
    const about = __ntsc_fs_os_stat(whole, false, -1);
    // 61440 is S_IFMT, and 0 is Node's UV_DIRENT_UNKNOWN: the entry went away.
    const entry = new __ntsc_fs_Dirent(name, this.__ntsc_folder, about.length > 1 ? about[1]! & 61440 : 0);
    if (this.__ntsc_recursive && entry.isDirectory()) this.__ntsc_waiting.push(whole);
    return entry;
  }

  read(callback?: __NtscFsRead): Promise<__ntsc_fs_Dirent | null> | undefined {
    if (callback === undefined) {
      return new Promise((resolve, reject) => {
        this.read((error, entry) => {
          if (error !== null) reject(error);
          else resolve(entry === undefined ? null : entry);
        });
      });
    }
    if (this.__ntsc_closed) throw __ntsc_fs_dir_closed();
    __ntsc_fs_later((): (() => void) => {
      const entry = this.readSync();
      return (): void => { callback(null, entry); };
    }, callback);
    return undefined;
  }

  closeSync(): void {
    if (this.__ntsc_closed) throw __ntsc_fs_dir_closed();
    this.__ntsc_closed = true;
    this.__ntsc_names = [];
    this.__ntsc_waiting = [];
  }

  close(callback?: __NtscFsClosed): Promise<void> | undefined {
    const failure = this.__ntsc_closed ? __ntsc_fs_dir_closed() : null;
    if (failure === null) this.closeSync();
    if (callback === undefined) return failure === null ? Promise.resolve() : Promise.reject(failure);
    __ntsc_process_set_immediate((): void => { callback(failure); }, []);
    return undefined;
  }

  entries(): __ntsc_fs_DirWalk {
    return new __ntsc_fs_DirWalk(this);
  }

  [Symbol.asyncIterator](): __ntsc_fs_DirWalk {
    return new __ntsc_fs_DirWalk(this);
  }
}

interface __NtscFsStep {
  done: boolean;
  value: __ntsc_fs_Dirent | undefined;
}

/** What `for await` walks: the folder closes at the end, at an error and when the loop stops before. */
class __ntsc_fs_DirWalk {
  __ntsc_dir: __ntsc_fs_Dir;
  __ntsc_over: boolean;

  constructor(dir: __ntsc_fs_Dir) {
    this.__ntsc_dir = dir;
    this.__ntsc_over = false;
  }

  async next(): Promise<__NtscFsStep> {
    if (this.__ntsc_over) return { done: true, value: undefined };
    let entry: __ntsc_fs_Dirent | null | undefined;
    try {
      entry = await this.__ntsc_dir.read();
    } catch (error) {
      await this.return();
      throw error;
    }
    if (entry === null || entry === undefined) return this.return();
    return { done: false, value: entry };
  }

  async return(): Promise<__NtscFsStep> {
    if (!this.__ntsc_over) {
      this.__ntsc_over = true;
      await this.__ntsc_dir.close();
    }
    return { done: true, value: undefined };
  }

  [Symbol.asyncIterator](): __ntsc_fs_DirWalk {
    return this;
  }
}

/** The names in `path`; Node's error of opendirSync has no path, and that of opendir, which gives `shown`, does. */
function __ntsc_fs_dir_names(path: string, shown: string | undefined): string[] {
  const names = __ntsc_fs_os_readdir(path), error = __ntsc_fs_os_dir_error();
  if (error < 0) throw __ntsc_fs_error(error, "opendir", shown, undefined);
  return names;
}

function __ntsc_fs_opendirSync(pathArg: unknown, options?: unknown): __ntsc_fs_Dir {
  const path = __ntsc_fs_path(pathArg, "path");
  return new __ntsc_fs_Dir(path, __ntsc_fs_option(options, "recursive") === true, __ntsc_fs_dir_names(path, undefined));
}

type __NtscFsOpened = (error: Error | null, dir?: __ntsc_fs_Dir) => void;

function __ntsc_fs_opendir(pathArg: unknown, options: { recursive?: boolean } | null | undefined | __NtscFsOpened, callback?: __NtscFsOpened): void {
  const done = typeof options === "function" ? options : __ntsc_fs_callback(options, callback);
  __ntsc_fs_later((): (() => void) => {
    const path = __ntsc_fs_path(pathArg, "path");
    const dir = new __ntsc_fs_Dir(path, __ntsc_fs_option(options, "recursive") === true, __ntsc_fs_dir_names(path, path));
    return (): void => { done(null, dir); };
  }, done);
}

export { __ntsc_fs_Dir as Dir, __ntsc_fs_opendir as opendir, __ntsc_fs_opendirSync as opendirSync, __ntsc_fs_Dir, __ntsc_fs_opendir, __ntsc_fs_opendirSync };
