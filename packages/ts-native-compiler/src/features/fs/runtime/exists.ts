/** fs.exists: the callback gets only whether the path is there. */
import { __ntsc_fs_existsSync } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";

function __ntsc_fs_exists(path: unknown, callback: (exists: boolean) => void): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    const there = __ntsc_fs_existsSync(path);
    return (): void => { done(there); };
  }, (): void => { done(false); });
}

export { __ntsc_fs_exists as exists, __ntsc_fs_exists };
