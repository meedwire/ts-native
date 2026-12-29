/** The mode of access and copyFile: three bits, 0 when it is not given. */
import { __ntsc_fs_set, __ntsc_fs_type_error } from "./index.ts";

export function __ntsc_fs_small_mode(mode: unknown): number {
  if (mode === undefined || mode === null) return 0;
  if (typeof mode !== "number") throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "mode must be int32 or null/undefined");
  if (mode >= 0 && mode <= 7 && Math.floor(mode) === mode) return mode;
  const error = new RangeError("mode is out of range: >= 0 && <= 7");
  __ntsc_fs_set(error, "code", "ERR_OUT_OF_RANGE");
  throw error;
}
