/**
 * native:os runtime: the parts of Node's os the programs and ported tests use
 * (EOL, endianness, platform, type, arch, release, hostname, tmpdir, homedir,
 * uptime, cpus, loadavg, totalmem, freemem, networkInterfaces),
 * woven only when a source imports native:os. Every supported target is
 * little-endian.
 */
import { __ntsc_os_loadavg, __ntsc_os_networkInterfaces } from "./interfaces.ts";
import {
  __ntsc_os_os_cpus,
  __ntsc_os_os_freemem,
  __ntsc_os_os_hostname,
  __ntsc_os_os_platform,
  __ntsc_os_os_totalmem,
  __ntsc_os_os_type,
  __ntsc_os_os_uname,
  __ntsc_os_os_uptime,
} from "./os-os.ts";
import { __ntsc_os_EOL, __ntsc_os_devNull, __ntsc_os_homedir, __ntsc_os_tmpdir } from "./places.ts";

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
  uptime: __ntsc_os_os_uptime,
  cpus: __ntsc_os_os_cpus,
  loadavg: __ntsc_os_loadavg,
  totalmem: __ntsc_os_os_totalmem,
  freemem: __ntsc_os_os_freemem,
  networkInterfaces: __ntsc_os_networkInterfaces,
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
  __ntsc_os_os_uptime as uptime,
  __ntsc_os_os_cpus as cpus,
  __ntsc_os_loadavg as loadavg,
  __ntsc_os_os_totalmem as totalmem,
  __ntsc_os_os_freemem as freemem,
  __ntsc_os_networkInterfaces as networkInterfaces,
};
export default __ntsc_os;
