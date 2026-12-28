/** The end of a line, the file that keeps nothing and the folders of the person, in the systems of Unix. */
import { __ntsc_os_env } from "./environment.ts";

export const __ntsc_os_EOL = "\n";
export const __ntsc_os_devNull = "/dev/null";

/** Node's tmpdir: TMPDIR, TMP or TEMP, else /tmp; a trailing slash is dropped. */
export function __ntsc_os_tmpdir(): string {
  let path = __ntsc_os_env("TMPDIR");
  if (path.byteLength === 0) path = __ntsc_os_env("TMP");
  if (path.byteLength === 0) path = __ntsc_os_env("TEMP");
  if (path.byteLength === 0) path = "/tmp";
  if (path.byteLength > 1 && path.byteAt(path.byteLength - 1) === 47) path = path.byteSlice(0, path.byteLength - 1);
  return path;
}

export function __ntsc_os_homedir(): string {
  return __ntsc_os_env("HOME");
}
