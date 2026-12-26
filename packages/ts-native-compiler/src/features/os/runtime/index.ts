/**
 * native:os runtime: the parts of Node's os the programs and ported tests use
 * (EOL, endianness, platform, type, arch, release, hostname, tmpdir, homedir),
 * woven only when a source imports native:os. Every supported target is
 * little-endian.
 */
import { __ntsc_process_env_value } from "native:process";
import { __ntsc_os_os_hostname, __ntsc_os_os_platform, __ntsc_os_os_type, __ntsc_os_os_uname } from "./os-os.ts";

const __ntsc_os_EOL = "\n";
const __ntsc_os_devNull = "/dev/null";

function __ntsc_os_endianness(): string {
  return "LE";
}

function __ntsc_os_platform(): string {
  return __ntsc_os_os_platform;
}

function __ntsc_os_type(): string {
  return __ntsc_os_os_type;
}

/** Node's process.arch names for uname's machine. */
function __ntsc_os_arch(): string {
  const machine = __ntsc_os_os_uname(4);
  if (machine === "arm64" || machine === "aarch64") return "arm64";
  if (machine === "x86_64" || machine === "amd64") return "x64";
  if (machine.startsWith("arm")) return "arm";
  return machine;
}

function __ntsc_os_release(): string {
  return __ntsc_os_os_uname(2);
}

function __ntsc_os_hostname(): string {
  return __ntsc_os_os_hostname();
}

function __ntsc_os_env(name: string): string {
  // A raw import from another runtime arrives untyped: the declared type keeps string methods.
  const value: string | undefined = __ntsc_process_env_value(name);
  return value === undefined ? "" : value;
}

/** Node's tmpdir: TMPDIR, TMP or TEMP, else /tmp; a trailing slash is dropped. */
function __ntsc_os_tmpdir(): string {
  let path = __ntsc_os_env("TMPDIR");
  if (path.byteLength === 0) path = __ntsc_os_env("TMP");
  if (path.byteLength === 0) path = __ntsc_os_env("TEMP");
  if (path.byteLength === 0) path = "/tmp";
  if (path.byteLength > 1 && path.byteAt(path.byteLength - 1) === 47) path = path.byteSlice(0, path.byteLength - 1);
  return path;
}

function __ntsc_os_homedir(): string {
  return __ntsc_os_env("HOME");
}

const __ntsc_os = {
  EOL: __ntsc_os_EOL,
  devNull: __ntsc_os_devNull,
  endianness: __ntsc_os_endianness,
  platform: __ntsc_os_platform,
  type: __ntsc_os_type,
  arch: __ntsc_os_arch,
  release: __ntsc_os_release,
  hostname: __ntsc_os_hostname,
  tmpdir: __ntsc_os_tmpdir,
  homedir: __ntsc_os_homedir,
};

export {
  __ntsc_os_EOL as EOL,
  __ntsc_os_devNull as devNull,
  __ntsc_os_endianness as endianness,
  __ntsc_os_platform as platform,
  __ntsc_os_type as type,
  __ntsc_os_arch as arch,
  __ntsc_os_release as release,
  __ntsc_os_hostname as hostname,
  __ntsc_os_tmpdir as tmpdir,
  __ntsc_os_homedir as homedir,
};
export default __ntsc_os;
