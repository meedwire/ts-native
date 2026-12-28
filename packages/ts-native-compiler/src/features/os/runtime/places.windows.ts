/** The end of a line, the file that keeps nothing and the folders of the person, in Windows. */
import { __ntsc_os_env } from "./environment.ts";

export const __ntsc_os_EOL = "\r\n";
export const __ntsc_os_devNull = "\\\\.\\nul";

/** Node's tmpdir: TEMP or TMP, else the `temp` of the system; a trailing backslash is dropped, but not the one of `C:\`. */
export function __ntsc_os_tmpdir(): string {
  let path = __ntsc_os_env("TEMP");
  if (path.byteLength === 0) path = __ntsc_os_env("TMP");
  if (path.byteLength === 0) path = __ntsc_os_env("SystemRoot") + "\\temp";
  const last = path.byteLength - 1;
  if (last > 0 && path.byteAt(last) === 92 && path.byteAt(last - 1) !== 58) path = path.byteSlice(0, last);
  return path;
}

export function __ntsc_os_homedir(): string {
  return __ntsc_os_env("USERPROFILE");
}
