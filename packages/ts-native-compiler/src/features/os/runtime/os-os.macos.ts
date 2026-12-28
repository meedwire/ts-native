/** native:os on Darwin: uname (five 256-byte fields), gethostname, sysctlbyname and the counters of the Mach host. */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";
import type { __NtscOsCpu } from "./shapes.ts";

const __ntsc_os_darwin = foreign.lib("c");
const __ntsc_os_darwin_malloc = __ntsc_os_darwin.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_darwin_free = __ntsc_os_darwin.fn<(address: ptr) => void>("free");
const __ntsc_os_darwin_uname = __ntsc_os_darwin.fn<(name: ptr) => i32>("uname");
const __ntsc_os_darwin_gethostname = __ntsc_os_darwin.fn<(name: ptr, size: usize) => i32>("gethostname");

const __ntsc_os_darwin_sysctl = __ntsc_os_darwin.fn<(name: utf8, value: ptr, size: ptr, from: ptr, fromSize: usize) => i32>("sysctlbyname");
const __ntsc_os_darwin_clock = __ntsc_os_darwin.fn<(clock: i32, time: ptr) => i32>("clock_gettime");
const __ntsc_os_darwin_sysconf = __ntsc_os_darwin.fn<(name: i32) => isize>("sysconf");
const __ntsc_os_darwin_host = __ntsc_os_darwin.fn<() => u32>("mach_host_self");
const __ntsc_os_darwin_task = __ntsc_os_darwin.fn<() => u32>("task_self_trap");
const __ntsc_os_darwin_statistics = __ntsc_os_darwin.fn<(host: u32, kind: i32, into: ptr, count: ptr) => i32>("host_statistics");
const __ntsc_os_darwin_processors = __ntsc_os_darwin.fn<(host: u32, kind: i32, processors: ptr, info: ptr, count: ptr) => i32>("host_processor_info");
const __ntsc_os_darwin_deallocate = __ntsc_os_darwin.fn<(task: u32, address: ptr, size: usize) => i32>("vm_deallocate");

export const __ntsc_os_os_platform = "darwin";
export const __ntsc_os_os_type = "Darwin";

function __ntsc_os_darwin_c_string(address: ptr, offset: number, max: number): string {
  let length = 0;
  while (length < max && mem.readU8(address, offset + length) !== 0) length += 1;
  return length > 0 ? __ntsc_string_from_bytes_native(mem.addr(address) + offset, length) : "";
}

/** utsname field `field` (0 sysname, 1 nodename, 2 release, 3 version, 4 machine). */
export function __ntsc_os_os_uname(field: number): string {
  const name = __ntsc_os_darwin_malloc(5 * 256);
  const value = __ntsc_os_darwin_uname(name) === 0 ? __ntsc_os_darwin_c_string(name, field * 256, 256) : "";
  __ntsc_os_darwin_free(name);
  return value;
}

export function __ntsc_os_os_hostname(): string {
  const name = __ntsc_os_darwin_malloc(256);
  const value = __ntsc_os_darwin_gethostname(name, 256) === 0 ? __ntsc_os_darwin_c_string(name, 0, 256) : "";
  __ntsc_os_darwin_free(name);
  return value;
}

/** The value of a name of the system, in a block the caller frees; 0 when there is no such name. */
function __ntsc_os_darwin_value(name: string): ptr {
  const room = 256;
  const block = __ntsc_os_darwin_malloc(room + 8);
  // A number can have 4 bytes.
  mem.writeUsize(block, 0, 0);
  mem.writeUsize(block, room, room);
  if (__ntsc_os_darwin_sysctl(name, block, mem.addr(block) + room, 0, 0) === 0) return block;
  __ntsc_os_darwin_free(block);
  return 0;
}

/** A value of 8 bytes, or 0 when there is no such name. */
function __ntsc_os_darwin_number(name: string): number {
  const block = __ntsc_os_darwin_value(name);
  if (mem.addr(block) === 0) return 0;
  const value = mem.readUsize(block, 0);
  __ntsc_os_darwin_free(block);
  return value;
}

/** Seconds since the system started, the time asleep included. */
export function __ntsc_os_os_uptime(): number {
  const time = __ntsc_os_darwin_malloc(16);
  __ntsc_os_darwin_clock(0, time);
  const now = mem.readUsize(time, 0);
  __ntsc_os_darwin_free(time);
  return now - __ntsc_os_darwin_number("kern.boottime");
}

export function __ntsc_os_os_totalmem(): number {
  return __ntsc_os_darwin_number("hw.memsize");
}

const __NTSC_OS_DARWIN_HOST_VM_INFO = 2;
const __NTSC_OS_DARWIN_PROCESSOR_CPU_LOAD_INFO = 2;
const __NTSC_OS_DARWIN_SC_CLK_TCK = 3;
const __NTSC_OS_DARWIN_SC_PAGESIZE = 29;

/** The pages nobody uses, the first of the 15 numbers of vm_statistics. */
export function __ntsc_os_os_freemem(): number {
  const block = __ntsc_os_darwin_malloc(15 * 4 + 4);
  mem.writeU32(block, 60, 15);
  const pages = __ntsc_os_darwin_statistics(__ntsc_os_darwin_host(), __NTSC_OS_DARWIN_HOST_VM_INFO, block, mem.addr(block) + 60) === 0 ? mem.readU32(block, 0) : 0;
  __ntsc_os_darwin_free(block);
  return pages * __ntsc_os_darwin_sysconf(__NTSC_OS_DARWIN_SC_PAGESIZE);
}

export function __ntsc_os_os_cpus(): __NtscOsCpu[] {
  const cpus: __NtscOsCpu[] = [];
  const brand = __ntsc_os_darwin_value("machdep.cpu.brand_string");
  const model = mem.addr(brand) === 0 ? "unknown" : __ntsc_os_darwin_c_string(brand, 0, 256);
  __ntsc_os_darwin_free(brand);
  // Apple's own processors do not say their frequency: 0, and not the 2400 that Node makes up.
  const speed = Math.floor(__ntsc_os_darwin_number("hw.cpufrequency") / 1000000);
  const tick = 1000 / __ntsc_os_darwin_sysconf(__NTSC_OS_DARWIN_SC_CLK_TCK);
  // The answer: how many processors at 0, where their numbers are at 8, how many numbers at 16.
  const answer = __ntsc_os_darwin_malloc(24);
  const place = mem.addr(answer);
  if (__ntsc_os_darwin_processors(__ntsc_os_darwin_host(), __NTSC_OS_DARWIN_PROCESSOR_CPU_LOAD_INFO, answer, place + 8, place + 16) === 0) {
    const loads = mem.readPtr(answer, 8);
    const count = mem.readU32(answer, 0);
    // Four counters each: user, system, idle, nice.
    for (let at = 0; at < count * 16; at += 16) {
      __ntsc_array_push_native(cpus, {
        model,
        speed,
        times: { user: mem.readU32(loads, at) * tick, nice: mem.readU32(loads, at + 12) * tick, sys: mem.readU32(loads, at + 4) * tick, idle: mem.readU32(loads, at + 8) * tick, irq: 0 },
      });
    }
    __ntsc_os_darwin_deallocate(__ntsc_os_darwin_task(), loads, mem.readU32(answer, 16) * 4);
  }
  __ntsc_os_darwin_free(answer);
  return cpus;
}

// getifaddrs(3), for interfaces.ts: AF_INET6, AF_LINK, and sockaddr_dl (length of the name at 5, of the address at 6; the name at 8, then the address).
export const __ntsc_os_os_AF_INET6 = 30;
export const __ntsc_os_os_AF_LINK = 18;

export function __ntsc_os_os_family(address: ptr): number {
  return mem.readU8(address, 1);
}

/** Where the 6 bytes of the physical address start in the sockaddr, or 0 when the interface has none. */
export function __ntsc_os_os_mac_offset(address: ptr): number {
  return mem.readU8(address, 6) === 6 ? 8 + mem.readU8(address, 5) : 0;
}
