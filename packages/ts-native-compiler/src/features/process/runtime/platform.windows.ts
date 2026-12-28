/**
 * native:process on Windows: kernel32 and the CRT, always linked. The system speaks UTF-16 and
 * the strings here are UTF-8. What there is to watch are sockets, and tcp-calls.windows.ts waits for
 * them: Winsock is another library, which only the programs that open one import.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { stringFromByte } from "native:string";
import { __ntsc_array_push_native } from "native:ts";

const __ntsc_process_win = foreign.lib("c");
const __ntsc_process_win_exit = __ntsc_process_win.fn<(code: i32) => void>("exit");
const __ntsc_process_win_write = __ntsc_process_win.fn<(fd: i32, text: utf8, length: usize) => i32>("write");
const __ntsc_process_win_malloc = __ntsc_process_win.fn<(size: usize) => ptr>("malloc");
const __ntsc_process_win_free = __ntsc_process_win.fn<(address: ptr) => void>("free");
const __ntsc_process_win_pid = __ntsc_process_win.fn<() => u32>("GetCurrentProcessId");
const __ntsc_process_win_self = __ntsc_process_win.fn<() => ptr>("GetCurrentProcess");
const __ntsc_process_win_error = __ntsc_process_win.fn<() => u32>("GetLastError");
const __ntsc_process_win_sleep = __ntsc_process_win.fn<(ms: u32) => void>("Sleep");
const __ntsc_process_win_narrow = __ntsc_process_win.fn<(page: u32, flags: u32, from: ptr, count: i32, to: ptr, room: i32, other: ptr, used: ptr) => i32>("WideCharToMultiByte");
const __ntsc_process_win_widen = __ntsc_process_win.fn<(page: u32, flags: u32, from: utf8, count: i32, to: ptr, room: i32) => i32>("MultiByteToWideChar");
const __ntsc_process_win_command = __ntsc_process_win.fn<() => ptr>("GetCommandLineW");
const __ntsc_process_win_environment = __ntsc_process_win.fn<() => ptr>("GetEnvironmentStringsW");
const __ntsc_process_win_environment_free = __ntsc_process_win.fn<(block: ptr) => i32>("FreeEnvironmentStringsW");
const __ntsc_process_win_cwd = __ntsc_process_win.fn<(room: u32, to: ptr) => u32>("GetCurrentDirectoryW");
const __ntsc_process_win_chdir = __ntsc_process_win.fn<(path: ptr) => i32>("SetCurrentDirectoryW");
const __ntsc_process_win_ticks = __ntsc_process_win.fn<(to: ptr) => i32>("QueryPerformanceCounter");
const __ntsc_process_win_second = __ntsc_process_win.fn<(to: ptr) => i32>("QueryPerformanceFrequency");
const __ntsc_process_win_memory = __ntsc_process_win.fn<(process: ptr, to: ptr, size: u32) => i32>("K32GetProcessMemoryInfo");

export const __ntsc_process_os_name = "win32";
const __NTSC_WIN_UTF8 = 65001;

/** The text of a NUL-terminated string of the system. */
function __ntsc_process_win_text(wide: ptr): string {
  const room = __ntsc_process_win_narrow(__NTSC_WIN_UTF8, 0, wide, -1, 0, 0, 0, 0);
  const bytes = __ntsc_process_win_malloc(room + 1);
  __ntsc_process_win_narrow(__NTSC_WIN_UTF8, 0, wide, -1, bytes, room, 0, 0);
  let text = "";
  let index = 0;
  while (index < room - 1) {
    text += stringFromByte(mem.readU8(bytes, index));
    index += 1;
  }
  __ntsc_process_win_free(bytes);
  return text;
}

/**
 * The arguments of the command line, by the rules of the C runtime: a quote starts and ends a part
 * with spaces, and backslashes are only special before a quote. In the name of the program they never are.
 */
export function __ntsc_process_os_argv(): string[] {
  const line = __ntsc_process_win_text(__ntsc_process_win_command());
  const out: string[] = [];
  let index = 0;
  while (index < line.byteLength) {
    let word = "";
    let quoted = false;
    while (index < line.byteLength) {
      const code = line.byteAt(index);
      if (!quoted && (code === 32 || code === 9)) break;
      let slashes = 0;
      if (out.length > 0) while (index + slashes < line.byteLength && line.byteAt(index + slashes) === 92) slashes += 1;
      if (slashes > 0) {
        index += slashes;
        const before = index < line.byteLength && line.byteAt(index) === 34;
        let kept = before ? slashes >> 1 : slashes;
        while (kept > 0) {
          word += "\\";
          kept -= 1;
        }
        if (before && (slashes & 1) === 1) {
          word += "\"";
          index += 1;
        }
        continue;
      }
      if (code === 34) {
        // Two quotes inside a quoted part are one of its text.
        if (quoted && out.length > 0 && index + 1 < line.byteLength && line.byteAt(index + 1) === 34) {
          word += "\"";
          index += 1;
        } else quoted = !quoted;
      } else word += line.byteSlice(index, index + 1);
      index += 1;
    }
    __ntsc_array_push_native(out, word);
    while (index < line.byteLength && (line.byteAt(index) === 32 || line.byteAt(index) === 9)) index += 1;
  }
  return out;
}

/** The names as the system has them; those that start with `=` are its own. */
export function __ntsc_process_os_environ(): string[] {
  const out: string[] = [];
  const block = __ntsc_process_win_environment();
  let at = mem.addr(block);
  while (at !== 0 && mem.readU16(at, 0) !== 0) {
    if (mem.readU16(at, 0) !== 61) __ntsc_array_push_native(out, __ntsc_process_win_text(at));
    while (mem.readU16(at, 0) !== 0) at += 2;
    at += 2;
  }
  __ntsc_process_win_environment_free(block);
  return out;
}

export function __ntsc_process_os_machine(): string {
  return "x86_64";
}

export function __ntsc_process_os_exit(code: number): void {
  __ntsc_process_win_exit(code);
}

export function __ntsc_process_os_write(fd: number, text: string): boolean {
  let rest = text;
  while (rest.byteLength > 0) {
    const written = __ntsc_process_win_write(fd, rest, rest.byteLength);
    if (written <= 0) return false;
    if (written >= rest.byteLength) return true;
    rest = rest.byteSlice(written);
  }
  return true;
}

export function __ntsc_process_os_pid(): number {
  return __ntsc_process_win_pid();
}

export function __ntsc_process_os_cwd(): string {
  const room = __ntsc_process_win_cwd(0, 0);
  const wide = __ntsc_process_win_malloc(room * 2 + 2);
  const length = __ntsc_process_win_cwd(room, wide);
  const path = length > 0 && length < room ? __ntsc_process_win_text(wide) : "";
  __ntsc_process_win_free(wide);
  return path;
}

export function __ntsc_process_os_chdir(path: string): number {
  const room = __ntsc_process_win_widen(__NTSC_WIN_UTF8, 0, path, -1, 0, 0);
  const wide = __ntsc_process_win_malloc(room * 2 + 2);
  __ntsc_process_win_widen(__NTSC_WIN_UTF8, 0, path, -1, wide, room);
  const done = __ntsc_process_win_chdir(wide);
  __ntsc_process_win_free(wide);
  return done !== 0 ? 0 : -1;
}

/** The last error of the system by the numbers of errno: ENOENT, EACCES, ENOTDIR, or EINVAL for the others. */
export function __ntsc_process_os_errno(): number {
  const code = __ntsc_process_win_error();
  if (code === 2 || code === 3) return 2;
  if (code === 5) return 13;
  return code === 267 ? 20 : 22;
}

type __NtscProcessWait = (fds: number[], events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number) => number;

let __ntsc_process_win_sockets: __NtscProcessWait | null = null;

/** `wait` waits for the sockets from now on (called when Winsock starts, before there is one). */
export function __ntsc_process_os_serve_sockets(wait: __NtscProcessWait): void {
  __ntsc_process_win_sockets = wait;
}

export function __ntsc_process_os_watch(_fd: number, _events: number, _previous: number): void {}

export function __ntsc_process_os_watch_child(_pid: number): boolean {
  return false;
}

/** A paused socket stays in the list with no event, and `select` refuses three empty sets at once instead of waiting. */
function __ntsc_process_win_watched(events: number[]): boolean {
  let index = 0;
  while (index < events.length) {
    if (events[index] !== 0) return true;
    index += 1;
  }
  return false;
}

/** With nothing to watch it only lets the time go by, 10 ms at most. */
export function __ntsc_process_os_wait(fds: number[], events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number): number {
  if (__ntsc_process_win_sockets !== null && __ntsc_process_win_watched(events)) return __ntsc_process_win_sockets(fds, events, readyFds, readyEvents, timeoutMs);
  __ntsc_process_win_sleep(timeoutMs < 0 || timeoutMs > 10 ? 10 : timeoutMs);
  return 0;
}

/** [seconds, nanoseconds] of the monotonic clock. */
export function __ntsc_process_os_hrtime(): number[] {
  const at = __ntsc_process_win_malloc(16);
  __ntsc_process_win_ticks(at);
  __ntsc_process_win_second(mem.addr(at) + 8);
  const ticks = mem.readUsize(at, 0);
  const second = mem.readUsize(at, 8);
  __ntsc_process_win_free(at);
  const parts: number[] = [];
  __ntsc_array_push_native(parts, Math.floor(ticks / second));
  __ntsc_array_push_native(parts, Math.floor((ticks % second) * 1000000000 / second));
  return parts;
}

export function __ntsc_process_os_monotonic_ms(): number {
  const now = __ntsc_process_os_hrtime();
  return now[0]! * 1000 + now[1]! / 1000000;
}

/** Windows has no numbers for these, and Node no such functions there. */
export function __ntsc_process_os_getuid(): number {
  throw new Error("process.getuid() não existe no Windows");
}

export function __ntsc_process_os_getgid(): number {
  throw new Error("process.getgid() não existe no Windows");
}

/** The working set in bytes: WorkingSetSize, at 16 of the 72 of PROCESS_MEMORY_COUNTERS. -1 when the system refuses. */
export function __ntsc_process_os_rss(): number {
  const info = __ntsc_process_win_malloc(72);
  mem.writeU32(info, 0, 72);
  const resident = __ntsc_process_win_memory(__ntsc_process_win_self(), info, 72) !== 0 ? mem.readUsize(info, 16) : -1;
  __ntsc_process_win_free(info);
  return resident;
}

/** The signals this target has: none, and listening to one or sending one is an error. */
export const __ntsc_process_os_signals: readonly string[] = [];

export function __ntsc_process_os_kill(_pid: number, _signal: number): number {
  throw new Error("native:process: os sinais ainda não existem no Windows");
}

export function __ntsc_process_os_signals_open(): number {
  throw new Error("native:process: os sinais ainda não existem no Windows");
}

export function __ntsc_process_os_signal_take(_signal: number): number {
  return -1;
}

export function __ntsc_process_os_signal_leave(_signal: number): void {}

export function __ntsc_process_os_signal_next(): number {
  return 0;
}

export function __ntsc_process_os_ppid(): number {
  throw new Error("process.ppid ainda não existe no Windows");
}

export function __ntsc_process_os_usage(): number[] {
  throw new Error("process.cpuUsage() e process.resourceUsage() ainda não existem no Windows");
}
