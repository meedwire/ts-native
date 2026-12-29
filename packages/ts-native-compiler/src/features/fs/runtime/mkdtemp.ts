/** fs.mkdtemp: a folder of a new name that only its owner opens. mkdir says who was first, so the name needs no secret. */
import { __NTSC_FS_EEXIST, __ntsc_fs_os_mkdir } from "./fs-os.ts";
import { __ntsc_fs_error, __ntsc_fs_path } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";

const __NTSC_FS_NAME_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function __ntsc_fs_mkdtempSync(prefixArg: unknown): string {
  const prefix = __ntsc_fs_path(prefixArg, "prefix");
  let result = -__NTSC_FS_EEXIST;
  for (let attempt = 0; attempt < 100 && result === -__NTSC_FS_EEXIST; attempt += 1) {
    let path = prefix;
    for (let letter = 0; letter < 6; letter += 1) {
      const at = Math.floor(Math.random() * __NTSC_FS_NAME_LETTERS.byteLength);
      path += __NTSC_FS_NAME_LETTERS.byteSlice(at, at + 1);
    }
    result = __ntsc_fs_os_mkdir(path, 448);
    if (result >= 0) return path;
  }
  throw __ntsc_fs_error(result, "mkdtemp", prefix + "XXXXXX", undefined);
}

function __ntsc_fs_mkdtemp(prefix: unknown, callback: (error: Error | null, path?: string) => void): void {
  const done = __ntsc_fs_callback(undefined, callback);
  __ntsc_fs_later((): (() => void) => {
    const path = __ntsc_fs_mkdtempSync(prefix);
    return (): void => { done(null, path); };
  }, done);
}

export { __ntsc_fs_mkdtemp as mkdtemp, __ntsc_fs_mkdtempSync as mkdtempSync, __ntsc_fs_mkdtemp, __ntsc_fs_mkdtempSync };
