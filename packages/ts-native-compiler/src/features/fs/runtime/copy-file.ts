/** fs.copyFile. COPYFILE_FICLONE asks for a copy that shares the blocks when the disk can, so a whole copy is right too; COPYFILE_FICLONE_FORCE takes nothing else, and it fails. */
import { __ntsc_fs_os_copy } from "./copy-os.ts";
import { __ntsc_fs_error, __ntsc_fs_path, __ntsc_fs_set } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";
import { __ntsc_fs_small_mode } from "./small-mode.ts";

type __NtscFsDone = (error: Error | null) => void;

function __ntsc_fs_copyFileSync(fromArg: unknown, toArg: unknown, modeArg?: unknown): void {
  const from = __ntsc_fs_path(fromArg, "src"), to = __ntsc_fs_path(toArg, "dest"), mode = __ntsc_fs_small_mode(modeArg);
  if ((mode & 4) !== 0) {
    const error = new Error("ENOSYS: function not implemented, copyfile '" + from + "' -> '" + to + "'");
    __ntsc_fs_set(error, "code", "ENOSYS");
    __ntsc_fs_set(error, "syscall", "copyfile");
    __ntsc_fs_set(error, "path", from);
    __ntsc_fs_set(error, "dest", to);
    throw error;
  }
  const result = __ntsc_fs_os_copy(from, to, (mode & 1) !== 0);
  if (result < 0) throw __ntsc_fs_error(result, "copyfile", from, to);
}

function __ntsc_fs_copyFile(from: unknown, to: unknown, mode: number | null | undefined | __NtscFsDone, callback?: __NtscFsDone): void {
  const done = typeof mode === "function" ? mode : __ntsc_fs_callback(mode, callback);
  __ntsc_fs_later((): (() => void) => {
    __ntsc_fs_copyFileSync(from, to, typeof mode === "function" ? undefined : mode);
    return (): void => { done(null); };
  }, done);
}

export { __ntsc_fs_copyFile as copyFile, __ntsc_fs_copyFileSync as copyFileSync, __ntsc_fs_copyFile, __ntsc_fs_copyFileSync };
