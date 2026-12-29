/** fs.access: whether the program may read, write or run a path. */
import { __ntsc_fs_os_access } from "./access-os.ts";
import { __ntsc_fs_error, __ntsc_fs_path } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";
import { __ntsc_fs_small_mode } from "./small-mode.ts";

type __NtscFsDone = (error: Error | null) => void;

function __ntsc_fs_accessSync(pathArg: unknown, modeArg?: unknown): void {
  const path = __ntsc_fs_path(pathArg, "path"), mode = __ntsc_fs_small_mode(modeArg);
  const result = __ntsc_fs_os_access(path, mode);
  if (result < 0) throw __ntsc_fs_error(result, "access", path, undefined);
}

function __ntsc_fs_access(path: unknown, mode: number | null | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof mode === "function" ? mode : __ntsc_fs_callback(mode, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_accessSync(path, typeof mode === "function" ? undefined : mode);
    return (): void => { done(null); };
  }, done);
}

export { __ntsc_fs_access as access, __ntsc_fs_accessSync as accessSync, __ntsc_fs_access, __ntsc_fs_accessSync };
