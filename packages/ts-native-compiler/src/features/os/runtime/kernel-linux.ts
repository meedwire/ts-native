/** What Linux and Android share of native:os: uname (struct utsname: six 65-byte fields, measured on arm64), gethostname, and what the kernel writes in /proc and /sys. */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";
import type { __NtscOsCpu } from "./shapes.ts";

const __ntsc_os_linux = foreign.lib("c");
const __ntsc_os_linux_malloc = __ntsc_os_linux.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_linux_free = __ntsc_os_linux.fn<(address: ptr) => void>("free");
const __ntsc_os_linux_uname = __ntsc_os_linux.fn<(name: ptr) => i32>("uname");
const __ntsc_os_linux_gethostname = __ntsc_os_linux.fn<(name: ptr, size: usize) => i32>("gethostname");

const __ntsc_os_linux_open = __ntsc_os_linux.fn<(path: utf8, flags: i32) => i32>("open");
const __ntsc_os_linux_read = __ntsc_os_linux.fn<(fd: i32, to: ptr, size: usize) => isize>("read");
const __ntsc_os_linux_close = __ntsc_os_linux.fn<(fd: i32) => i32>("close");
const __ntsc_os_linux_sysconf = __ntsc_os_linux.fn<(name: i32) => isize>("sysconf");

export const __ntsc_os_os_type = "Linux";

function __ntsc_os_linux_c_string(address: ptr, offset: number, max: number): string {
  let length = 0;
  while (length < max && mem.readU8(address, offset + length) !== 0) length += 1;
  return length > 0 ? __ntsc_string_from_bytes_native(mem.addr(address) + offset, length) : "";
}

/** utsname field `field` (0 sysname, 1 nodename, 2 release, 3 version, 4 machine); Linux fields are 65 bytes, not Darwin's 256. */
export function __ntsc_os_os_uname(field: number): string {
  const name = __ntsc_os_linux_malloc(6 * 65 + 8);
  const value = __ntsc_os_linux_uname(name) === 0 ? __ntsc_os_linux_c_string(name, field * 65, 65) : "";
  __ntsc_os_linux_free(name);
  return value;
}

export function __ntsc_os_os_hostname(): string {
  const name = __ntsc_os_linux_malloc(256);
  const value = __ntsc_os_linux_gethostname(name, 256) === 0 ? __ntsc_os_linux_c_string(name, 0, 256) : "";
  __ntsc_os_linux_free(name);
  return value;
}

/** The whole text of a file of the kernel, or "" when there is none. */
export function __ntsc_os_linux_text(path: string): string {
  const fd = __ntsc_os_linux_open(path, 0);
  if (fd < 0) return "";
  const size = 16384;
  const buffer = __ntsc_os_linux_malloc(size);
  let text = "";
  while (true) {
    const count = __ntsc_os_linux_read(fd, buffer, size);
    if (count <= 0) break;
    text += __ntsc_string_from_bytes_native(mem.addr(buffer), count);
  }
  __ntsc_os_linux_free(buffer);
  __ntsc_os_linux_close(fd);
  return text;
}

/** A line of /proc/meminfo, in bytes. */
function __ntsc_os_linux_memory(name: string): number {
  for (const line of __ntsc_os_linux_text("/proc/meminfo").split("\n")) {
    if (line.startsWith(name)) return Number(line.byteSlice(name.byteLength).trim().split(" ")[0]) * 1024;
  }
  return 0;
}

export function __ntsc_os_os_totalmem(): number {
  return __ntsc_os_linux_memory("MemTotal:");
}

/** What a program can still take: the caches the kernel gives back count, as in Node. */
export function __ntsc_os_os_freemem(): number {
  return __ntsc_os_linux_memory("MemAvailable:");
}

const __NTSC_OS_LINUX_SC_CLK_TCK = 2;

export function __ntsc_os_os_cpus(): __NtscOsCpu[] {
  // The name and the frequency of each processor: x86 has them in /proc/cpuinfo, arm64 has none.
  const models: string[] = [];
  const megahertz: number[] = [];
  for (const line of __ntsc_os_linux_text("/proc/cpuinfo").split("\n")) {
    if (line.startsWith("model name")) __ntsc_array_push_native(models, line.byteSlice(line.byteIndexOf(":") + 1).trim());
    else if (line.startsWith("cpu MHz")) __ntsc_array_push_native(megahertz, Number(line.byteSlice(line.byteIndexOf(":") + 1).trim()));
  }
  const tick = 1000 / __ntsc_os_linux_sysconf(__NTSC_OS_LINUX_SC_CLK_TCK);
  const cpus: __NtscOsCpu[] = [];
  for (const line of __ntsc_os_linux_text("/proc/stat").split("\n")) {
    // `cpu0 user nice system idle iowait irq …`; the line `cpu ` is the sum of all.
    if (!line.startsWith("cpu") || line.startsWith("cpu ")) continue;
    const parts = line.split(" ");
    // What it runs at now; a virtual machine only has the one of /proc/cpuinfo.
    const kilohertz = Number(__ntsc_os_linux_text("/sys/devices/system/cpu/" + parts[0] + "/cpufreq/scaling_cur_freq").trim());
    const model = models[cpus.length];
    const listed = megahertz[cpus.length];
    __ntsc_array_push_native(cpus, {
      model: model === undefined ? "unknown" : model,
      speed: Math.floor(kilohertz > 0 || listed === undefined ? kilohertz / 1000 : listed),
      times: { user: Number(parts[1]) * tick, nice: Number(parts[2]) * tick, sys: Number(parts[3]) * tick, idle: Number(parts[4]) * tick, irq: Number(parts[6]) * tick },
    });
  }
  return cpus;
}

// getifaddrs(3), for interfaces.ts: AF_INET6, AF_PACKET, and sockaddr_ll (length of the address at 11, the address at 12).
export const __ntsc_os_os_AF_INET6 = 10;
export const __ntsc_os_os_AF_LINK = 17;

export function __ntsc_os_os_family(address: ptr): number {
  return mem.readU16(address, 0);
}

/** Where the 6 bytes of the physical address start in the sockaddr, or 0 when the interface has none. */
export function __ntsc_os_os_mac_offset(address: ptr): number {
  return mem.readU8(address, 11) === 6 ? 12 : 0;
}
