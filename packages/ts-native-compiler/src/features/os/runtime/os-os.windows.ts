/** native:os on Windows: kernel32 (the name, the memory, the clock), ntdll (the version and the time of each processor) and what the registry says of the processors. */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";
import type { __NtscOsCpu } from "./shapes.ts";

const __ntsc_os_win = foreign.lib("c");
const __ntsc_os_win_malloc = __ntsc_os_win.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_win_free = __ntsc_os_win.fn<(address: ptr) => void>("free");
const __ntsc_os_win_narrow = __ntsc_os_win.fn<(page: u32, flags: u32, from: ptr, count: i32, to: ptr, room: i32, other: ptr, used: ptr) => i32>("WideCharToMultiByte");
const __ntsc_os_win_name = __ntsc_os_win.fn<(kind: i32, to: ptr, room: ptr) => i32>("GetComputerNameExW");
const __ntsc_os_win_memory = __ntsc_os_win.fn<(into: ptr) => i32>("GlobalMemoryStatusEx");
const __ntsc_os_win_ticks = __ntsc_os_win.fn<() => usize>("GetTickCount64");
const __ntsc_os_win_native = foreign.lib("ntdll");
const __ntsc_os_win_version = __ntsc_os_win_native.fn<(into: ptr) => i32>("RtlGetVersion");
const __ntsc_os_win_query = __ntsc_os_win_native.fn<(kind: i32, into: ptr, size: u32, used: ptr) => i32>("NtQuerySystemInformation");
const __ntsc_os_win_registry = foreign.lib("advapi32").fn<(root: isize, key: utf8, name: utf8, flags: u32, kind: ptr, into: ptr, size: ptr) => i32>("RegGetValueA");

export const __ntsc_os_os_platform = "win32";
export const __ntsc_os_os_type = "Windows_NT";

const __NTSC_OS_WIN_UTF8 = 65001;
/** ComputerNameDnsHostname: what gethostname answers, without starting Winsock. */
const __NTSC_OS_WIN_DNS_NAME = 1;
/** SystemProcessorPerformanceInformation: idle, kernel (the idle included), user, DPC and interrupt in 100 ns, 48 bytes for each processor. */
const __NTSC_OS_WIN_PROCESSOR_TIMES = 8;
const __NTSC_OS_WIN_TIMES_SIZE = 48;
const __NTSC_OS_WIN_TEXT = 2;
const __NTSC_OS_WIN_NUMBER = 16;
/** HKEY_LOCAL_MACHINE, a handle with its sign. */
const __NTSC_OS_WIN_MACHINE = -2147483646;

/** `10.0.26100`: what Node calls the release. RtlGetVersion does not lie to a program without a manifest. */
function __ntsc_os_win_release(): string {
  const size = 276;
  const block = __ntsc_os_win_malloc(size);
  mem.writeU32(block, 0, size);
  const value = __ntsc_os_win_version(block) === 0 ? mem.readU32(block, 4) + "." + mem.readU32(block, 8) + "." + mem.readU32(block, 12) : "";
  __ntsc_os_win_free(block);
  return value;
}

/** The fields of uname (0 sysname, 1 nodename, 2 release, 3 version, 4 machine); x86_64 is the one Windows this compiler makes. */
export function __ntsc_os_os_uname(field: number): string {
  if (field === 0) return __ntsc_os_os_type;
  if (field === 1) return __ntsc_os_os_hostname();
  if (field === 4) return "x86_64";
  return __ntsc_os_win_release();
}

export function __ntsc_os_os_hostname(): string {
  const units = 256;
  const wide = __ntsc_os_win_malloc(units * 2 + 8);
  mem.writeU32(wide, units * 2, units);
  let value = "";
  if (__ntsc_os_win_name(__NTSC_OS_WIN_DNS_NAME, wide, mem.addr(wide) + units * 2) !== 0) {
    const bytes = __ntsc_os_win_malloc(units * 3);
    const count = __ntsc_os_win_narrow(__NTSC_OS_WIN_UTF8, 0, wide, mem.readU32(wide, units * 2), bytes, units * 3, 0, 0);
    if (count > 0) value = __ntsc_string_from_bytes_native(mem.addr(bytes), count);
    __ntsc_os_win_free(bytes);
  }
  __ntsc_os_win_free(wide);
  return value;
}

/** Seconds since the system started, the time asleep included. */
export function __ntsc_os_os_uptime(): number {
  return __ntsc_os_win_ticks() / 1000;
}

/** A number of MEMORYSTATUSEX, in bytes: the total is at 8 and what is free at 16. */
function __ntsc_os_win_bytes(offset: number): number {
  const size = 64;
  const block = __ntsc_os_win_malloc(size);
  mem.writeU32(block, 0, size);
  const value = __ntsc_os_win_memory(block) === 0 ? 0 : mem.readUsize(block, offset);
  __ntsc_os_win_free(block);
  return value;
}

export function __ntsc_os_os_totalmem(): number {
  return __ntsc_os_win_bytes(8);
}

export function __ntsc_os_os_freemem(): number {
  return __ntsc_os_win_bytes(16);
}

/** A value the registry has of a processor, in `into`, whose last 4 bytes get the size; false when there is none. */
function __ntsc_os_win_processor(index: number, name: string, kind: number, into: ptr, room: number): boolean {
  mem.writeU32(into, room, room);
  return __ntsc_os_win_registry(__NTSC_OS_WIN_MACHINE, "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\" + index, name, kind, 0, into, mem.addr(into) + room) === 0;
}

export function __ntsc_os_os_cpus(): __NtscOsCpu[] {
  const cpus: __NtscOsCpu[] = [];
  const most = 256;
  const room = 256;
  const size = most * __NTSC_OS_WIN_TIMES_SIZE;
  const times = __ntsc_os_win_malloc(size + 8);
  const value = __ntsc_os_win_malloc(room + 8);
  const used = __ntsc_os_win_query(__NTSC_OS_WIN_PROCESSOR_TIMES, times, size, mem.addr(times) + size) === 0 ? mem.readU32(times, size) : 0;
  for (let at = 0; at < used; at += __NTSC_OS_WIN_TIMES_SIZE) {
    const index = cpus.length;
    let model = "unknown";
    if (__ntsc_os_win_processor(index, "ProcessorNameString", __NTSC_OS_WIN_TEXT, value, room)) {
      let length = 0;
      while (length < room && mem.readU8(value, length) !== 0) length += 1;
      if (length > 0) model = __ntsc_string_from_bytes_native(mem.addr(value), length);
    }
    const speed = __ntsc_os_win_processor(index, "~MHz", __NTSC_OS_WIN_NUMBER, value, room) ? mem.readU32(value, 0) : 0;
    const idle = mem.readUsize(times, at);
    __ntsc_array_push_native(cpus, {
      model,
      speed,
      times: {
        user: Math.floor(mem.readUsize(times, at + 16) / 10000),
        nice: 0,
        sys: Math.floor((mem.readUsize(times, at + 8) - idle) / 10000),
        idle: Math.floor(idle / 10000),
        irq: Math.floor(mem.readUsize(times, at + 32) / 10000),
      },
    });
  }
  __ntsc_os_win_free(value);
  __ntsc_os_win_free(times);
  return cpus;
}
