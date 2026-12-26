/**
 * native:child_process system calls on Linux (musl and glibc). A child gets only the descriptors
 * its stdio names, and its signal mask and dispositions start from the defaults, as libuv's
 * uv_spawn leaves them. Results are values, or a negative errno.
 * Values MEASURED on arm64 Linux (Alpine/musl, Mi 12 Lite, 2026-12-11) with a C probe; they differ
 * from Darwin in: errno by `__errno_location`; no POSIX_SPAWN_CLOEXEC_DEFAULT and no
 * `posix_spawn_file_actions_addinherit_np` (the parent's descriptors stay open in the child unless
 * they carry FD_CLOEXEC, so the stdio pairs are created with SOCK_CLOEXEC=524288 and an inherited
 * slot is `dup2(i, i)`); sizeof(posix_spawn_file_actions_t)=80, sizeof(posix_spawnattr_t)=336,
 * sizeof(sigset_t)=128 (filled by sigfillset/sigemptyset, not by writing a 32-bit word);
 * O_NONBLOCK=2048 (Darwin 4); EAGAIN=11 (Darwin 35); fcntl is variadic but on Linux arm64 the
 * variadic argument travels in a register (no variadicFixedArity); no clock_gettime_nsec_np, so
 * clock_gettime(CLOCK_MONOTONIC=1) into a 16-byte timespec; struct pollfd is the same 8 bytes
 * (events at 4, revents at 6; POLLIN=1, POLLOUT=4); WNOHANG=1; POSIX_SPAWN_SETSIGDEF=4,
 * POSIX_SPAWN_SETSIGMASK=8; wait status: exit code in bits 8..15, signal in bits 0..6 (127 stopped).
 * Signals: SIGBUS=7, SIGUSR1=10, SIGUSR2=12, SIGCHLD=17, SIGCONT=18, SIGSTOP=19, SIGTSTP=20 (Darwin: 10, 30, 31, 20, 19, 17, 18).
 * errno: EAGAIN=11; ENOENT=2, EACCES=13, ESRCH=3, EPERM=1, E2BIG=7, ENOEXEC=8, ENOTDIR=20, EINVAL=22.
 * The layouts are the same on x86_64 Linux, which has NOT been validated; glibc was not executed.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_data_address_native, __ntsc_string_out_native, __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_cp_linux = foreign.lib("c");
const __ntsc_cp_linux_errno_address = __ntsc_cp_linux.fn<() => ptr>("__errno_location");
const __ntsc_cp_linux_malloc = __ntsc_cp_linux.fn<(size: usize) => ptr>("malloc");
const __ntsc_cp_linux_free = __ntsc_cp_linux.fn<(address: ptr) => void>("free");
const __ntsc_cp_linux_socketpair = __ntsc_cp_linux.fn<(domain: i32, type: i32, protocol: i32, fds: ptr) => i32>("socketpair");
const __ntsc_cp_linux_close = __ntsc_cp_linux.fn<(fd: i32) => i32>("close");
const __ntsc_cp_linux_spawn = __ntsc_cp_linux.fn<(pid: ptr, path: utf8, actions: ptr, attributes: ptr, argv: ptr, envp: ptr) => i32>("posix_spawn");
const __ntsc_cp_linux_spawnp = __ntsc_cp_linux.fn<(pid: ptr, file: utf8, actions: ptr, attributes: ptr, argv: ptr, envp: ptr) => i32>("posix_spawnp");
const __ntsc_cp_linux_actions_init = __ntsc_cp_linux.fn<(actions: ptr) => i32>("posix_spawn_file_actions_init");
const __ntsc_cp_linux_actions_destroy = __ntsc_cp_linux.fn<(actions: ptr) => i32>("posix_spawn_file_actions_destroy");
const __ntsc_cp_linux_actions_dup2 = __ntsc_cp_linux.fn<(actions: ptr, fd: i32, target: i32) => i32>("posix_spawn_file_actions_adddup2");
const __ntsc_cp_linux_actions_open = __ntsc_cp_linux.fn<(actions: ptr, fd: i32, path: utf8, flags: i32, mode: i32) => i32>("posix_spawn_file_actions_addopen");
const __ntsc_cp_linux_actions_chdir = __ntsc_cp_linux.fn<(actions: ptr, path: utf8) => i32>("posix_spawn_file_actions_addchdir_np");
const __ntsc_cp_linux_attr_init = __ntsc_cp_linux.fn<(attributes: ptr) => i32>("posix_spawnattr_init");
const __ntsc_cp_linux_attr_destroy = __ntsc_cp_linux.fn<(attributes: ptr) => i32>("posix_spawnattr_destroy");
const __ntsc_cp_linux_attr_flags = __ntsc_cp_linux.fn<(attributes: ptr, flags: i32) => i32>("posix_spawnattr_setflags");
const __ntsc_cp_linux_attr_sigdefault = __ntsc_cp_linux.fn<(attributes: ptr, signals: ptr) => i32>("posix_spawnattr_setsigdefault");
const __ntsc_cp_linux_attr_sigmask = __ntsc_cp_linux.fn<(attributes: ptr, signals: ptr) => i32>("posix_spawnattr_setsigmask");
const __ntsc_cp_linux_waitpid = __ntsc_cp_linux.fn<(pid: i32, status: ptr, options: i32) => i32>("waitpid");
const __ntsc_cp_linux_kill = __ntsc_cp_linux.fn<(pid: i32, signal: i32) => i32>("kill");
const __ntsc_cp_linux_realloc = __ntsc_cp_linux.fn<(address: ptr, size: usize) => ptr>("realloc");
const __ntsc_cp_linux_read = __ntsc_cp_linux.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
const __ntsc_cp_linux_write = __ntsc_cp_linux.fn<(fd: i32, text: utf8, size: usize) => isize>("write");
const __ntsc_cp_linux_poll = __ntsc_cp_linux.fn<(fds: ptr, count: usize, timeoutMs: i32) => i32>("poll");
const __ntsc_cp_linux_get_flags = __ntsc_cp_linux.fn<(fd: i32, command: i32) => i32>("fcntl");
const __ntsc_cp_linux_set_flags = __ntsc_cp_linux.fn<(fd: i32, command: i32, flags: i32) => i32>("fcntl");
const __ntsc_cp_linux_clock_gettime = __ntsc_cp_linux.fn<(clock: i32, spec: ptr) => i32>("clock_gettime");
const __ntsc_cp_linux_sigfillset = __ntsc_cp_linux.fn<(signals: ptr) => i32>("sigfillset");
const __ntsc_cp_linux_sigemptyset = __ntsc_cp_linux.fn<(signals: ptr) => i32>("sigemptyset");

const __NTSC_CP_AF_UNIX = 1;
const __NTSC_CP_SOCK_STREAM = 1;
const __NTSC_CP_O_RDWR = 2;
const __NTSC_CP_WNOHANG = 1;
const __NTSC_CP_POSIX_SPAWN_SETSIGDEF = 4;
const __NTSC_CP_POSIX_SPAWN_SETSIGMASK = 8;
const __NTSC_CP_SOCK_CLOEXEC = 524288;
const __NTSC_CP_O_NONBLOCK = 2048;
const __NTSC_CP_EAGAIN = 11;
const __NTSC_CP_CLOCK_MONOTONIC = 1;
const __NTSC_CP_SIGSET_SIZE = 128;
const __NTSC_CP_SPAWN_FILE_ACTIONS_SIZE = 80;
const __NTSC_CP_SPAWN_ATTR_SIZE = 336;
/** The child's stdio slot: the parent's descriptor of the same number. */
export const __NTSC_CP_STDIO_INHERIT = -1;
/** The child's stdio slot: /dev/null. */
export const __NTSC_CP_STDIO_IGNORE = -2;

function __ntsc_cp_linux_errno(): number {
  return mem.readI32(__ntsc_cp_linux_errno_address(), 0);
}

/** Two connected AF_UNIX stream sockets (libuv's stdio pipes): [parent, child], or [-errno]. */
export function __ntsc_cp_os_socketpair(): number[] {
  const fds = __ntsc_cp_linux_malloc(8);
  const out: number[] = [];
  if (__ntsc_cp_linux_socketpair(__NTSC_CP_AF_UNIX, __NTSC_CP_SOCK_STREAM + __NTSC_CP_SOCK_CLOEXEC, 0, fds) !== 0) {
    __ntsc_array_push_native(out, -__ntsc_cp_linux_errno());
  } else {
    __ntsc_array_push_native(out, mem.readI32(fds, 0));
    __ntsc_array_push_native(out, mem.readI32(fds, 4));
  }
  __ntsc_cp_linux_free(fds);
  return out;
}

export function __ntsc_cp_os_close(fd: number): void {
  __ntsc_cp_linux_close(fd);
}

/** A NUL-terminated copy of `given` (freed by the caller). */
function __ntsc_cp_linux_c_string(given: string): ptr {
  const text: string = __ntsc_string_out_native(given);
  const out = __ntsc_cp_linux_malloc(text.byteLength + 1);
  if (text.byteLength > 0) mem.copy(out, __ntsc_string_data_address_native(text), text.byteLength);
  mem.writeU8(out, text.byteLength, 0);
  return out;
}

/** A NULL-terminated vector of C strings; the strings land in `owned` to be freed. */
function __ntsc_cp_linux_vector(items: string[], owned: ptr[]): ptr {
  const vector = __ntsc_cp_linux_malloc((items.length + 1) * 8);
  let index = 0;
  while (index < items.length) {
    const text = __ntsc_cp_linux_c_string(items[index]!);
    __ntsc_array_push_native(owned, text);
    mem.writeUsize(vector, index * 8, mem.addr(text));
    index += 1;
  }
  mem.writeUsize(vector, items.length * 8, 0);
  __ntsc_array_push_native(owned, vector);
  return vector;
}

/**
 * Starts `file` with `args` (args[0] is the program name) and `env`
 * ("NAME=value"), in `cwd` when not empty. `stdio[i]` is the descriptor the
 * child gets as fd i, or __NTSC_CP_STDIO_INHERIT / __NTSC_CP_STDIO_IGNORE.
 * `search` looks `file` up in PATH. The pid, or a negative errno.
 */
export function __ntsc_cp_os_spawn(file: string, args: string[], env: string[], cwd: string, stdio: number[], search: boolean): number {
  const owned: ptr[] = [];
  const argv = __ntsc_cp_linux_vector(args, owned);
  const envp = __ntsc_cp_linux_vector(env, owned);
  const actions = __ntsc_cp_linux_malloc(__NTSC_CP_SPAWN_FILE_ACTIONS_SIZE);
  const attributes = __ntsc_cp_linux_malloc(__NTSC_CP_SPAWN_ATTR_SIZE);
  const signals = __ntsc_cp_linux_malloc(__NTSC_CP_SIGSET_SIZE);
  const pidCell = __ntsc_cp_linux_malloc(8);
  __ntsc_cp_linux_actions_init(actions);
  __ntsc_cp_linux_attr_init(attributes);
  let index = 0;
  while (index < stdio.length) {
    const fd = stdio[index]!;
    if (fd === __NTSC_CP_STDIO_INHERIT) __ntsc_cp_linux_actions_dup2(actions, index, index);
    else if (fd === __NTSC_CP_STDIO_IGNORE) __ntsc_cp_linux_actions_open(actions, index, "/dev/null", __NTSC_CP_O_RDWR, 0);
    else __ntsc_cp_linux_actions_dup2(actions, fd, index);
    index += 1;
  }
  if (cwd.byteLength > 0) __ntsc_cp_linux_actions_chdir(actions, cwd);
  // Every signal back to its default disposition, and nothing blocked (sigset_t is 128 bytes).
  __ntsc_cp_linux_sigfillset(signals);
  __ntsc_cp_linux_attr_sigdefault(attributes, signals);
  __ntsc_cp_linux_sigemptyset(signals);
  __ntsc_cp_linux_attr_sigmask(attributes, signals);
  __ntsc_cp_linux_attr_flags(attributes, __NTSC_CP_POSIX_SPAWN_SETSIGDEF + __NTSC_CP_POSIX_SPAWN_SETSIGMASK);
  const status = search
    ? __ntsc_cp_linux_spawnp(pidCell, file, actions, attributes, argv, envp)
    : __ntsc_cp_linux_spawn(pidCell, file, actions, attributes, argv, envp);
  const pid = status === 0 ? mem.readI32(pidCell, 0) : -status;
  __ntsc_cp_linux_actions_destroy(actions);
  __ntsc_cp_linux_attr_destroy(attributes);
  __ntsc_cp_linux_free(actions);
  __ntsc_cp_linux_free(attributes);
  __ntsc_cp_linux_free(signals);
  __ntsc_cp_linux_free(pidCell);
  index = 0;
  while (index < owned.length) {
    __ntsc_cp_linux_free(owned[index]!);
    index += 1;
  }
  return pid;
}

/**
 * waitpid: [] while `pid` runs (or when `block` is false and it has not
 * ended), [exitCode, -1] after exit(), [-1, signal] after a signal.
 */
export function __ntsc_cp_os_wait(pid: number, block: boolean): number[] {
  const statusCell = __ntsc_cp_linux_malloc(8);
  const out: number[] = [];
  const result = __ntsc_cp_linux_waitpid(pid, statusCell, block ? 0 : __NTSC_CP_WNOHANG);
  if (result === pid) {
    const status = mem.readI32(statusCell, 0);
    const low = status & 127;
    if (low === 0) {
      __ntsc_array_push_native(out, (status >> 8) & 255);
      __ntsc_array_push_native(out, -1);
    } else if (low !== 127) {
      __ntsc_array_push_native(out, -1);
      __ntsc_array_push_native(out, low);
    }
  }
  __ntsc_cp_linux_free(statusCell);
  return out;
}

export function __ntsc_cp_os_kill(pid: number, signal: number): number {
  return __ntsc_cp_linux_kill(pid, signal) === 0 ? 0 : -__ntsc_cp_linux_errno();
}

/** Linux's signal numbers by name (the ones Node's os.constants.signals lists). */
export function __ntsc_cp_os_signal_number(name: string): number {
  if (name === "SIGHUP") return 1;
  if (name === "SIGINT") return 2;
  if (name === "SIGQUIT") return 3;
  if (name === "SIGILL") return 4;
  if (name === "SIGTRAP") return 5;
  if (name === "SIGABRT") return 6;
  if (name === "SIGBUS") return 7;
  if (name === "SIGFPE") return 8;
  if (name === "SIGKILL") return 9;
  if (name === "SIGUSR1") return 10;
  if (name === "SIGSEGV") return 11;
  if (name === "SIGUSR2") return 12;
  if (name === "SIGPIPE") return 13;
  if (name === "SIGALRM") return 14;
  if (name === "SIGTERM") return 15;
  if (name === "SIGCHLD") return 17;
  if (name === "SIGCONT") return 18;
  if (name === "SIGSTOP") return 19;
  if (name === "SIGTSTP") return 20;
  if (name === "SIGTTIN") return 21;
  if (name === "SIGTTOU") return 22;
  if (name === "SIGWINCH") return 28;
  return -1;
}

export function __ntsc_cp_os_signal_name(signal: number): string {
  const names = ["SIGHUP", "SIGINT", "SIGQUIT", "SIGILL", "SIGTRAP", "SIGABRT", "SIGBUS", "SIGFPE", "SIGKILL", "SIGUSR1", "SIGSEGV", "SIGUSR2", "SIGPIPE", "SIGALRM", "SIGTERM", "SIGCHLD", "SIGCONT", "SIGSTOP", "SIGTSTP", "SIGTTIN", "SIGTTOU", "SIGWINCH"];
  let index = 0;
  while (index < names.length) {
    if (__ntsc_cp_os_signal_number(names[index]!) === signal) return names[index]!;
    index += 1;
  }
  return "";
}

export function __ntsc_cp_os_errno_code(errno: number): string {
  if (errno === 2) return "ENOENT";
  if (errno === 13) return "EACCES";
  if (errno === 3) return "ESRCH";
  if (errno === 1) return "EPERM";
  if (errno === 7) return "E2BIG";
  if (errno === 8) return "ENOEXEC";
  if (errno === 20) return "ENOTDIR";
  if (errno === 11) return "EAGAIN";
  if (errno === 22) return "EINVAL";
  return "EIO";
}

/** The outcome of a synchronous run: pid < 0 is a spawn errno; signal > 0 when a signal ended it. */
export interface __NtscCpSyncRun {
  pid: number;
  status: number;
  signal: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

/** A byte buffer grown by realloc (appending to a string would copy it each time). */
class __ntsc_cp_linux_Bytes {
  address: ptr;
  length: number;
  capacity: number;

  constructor() {
    this.capacity = 65536;
    this.address = __ntsc_cp_linux_malloc(this.capacity);
    this.length = 0;
  }

  /** Reads what `fd` has into the buffer: the byte count, 0 at EOF, -1 when it would block. */
  readFrom(fd: number): number {
    if (this.capacity - this.length < 65536) {
      this.capacity = this.capacity * 2;
      this.address = __ntsc_cp_linux_realloc(this.address, this.capacity);
    }
    const count = __ntsc_cp_linux_read(fd, mem.addr(this.address) + this.length, 65536);
    if (count > 0) this.length += count;
    return count;
  }

  /** The bytes as a byte string; the memory is released. */
  take(): string {
    const text = this.length > 0 ? __ntsc_string_from_bytes_native(mem.addr(this.address), this.length) : "";
    __ntsc_cp_linux_free(this.address);
    return text;
  }
}

/** CLOCK_MONOTONIC in nanoseconds (fits the 61-bit tagged int for any realistic uptime). */
function __ntsc_cp_linux_clock_ns(): number {
  const spec = __ntsc_cp_linux_malloc(16);
  __ntsc_cp_linux_clock_gettime(__NTSC_CP_CLOCK_MONOTONIC, spec);
  const nanoseconds = mem.readUsize(spec, 0) * 1000000000 + mem.readUsize(spec, 8);
  __ntsc_cp_linux_free(spec);
  return nanoseconds;
}

function __ntsc_cp_linux_nonblock(fd: number): void {
  __ntsc_cp_linux_set_flags(fd, 4, __ntsc_cp_linux_get_flags(fd, 3) | __NTSC_CP_O_NONBLOCK);
}

/**
 * Node's spawnSync: runs the child to its end, writing `input` to its stdin
 * pipe and collecting the stdout/stderr pipes (`modes[i]` 0 is a pipe, else as
 * in __ntsc_cp_os_spawn). Past `timeoutMs` (> 0) it sends `killSignal` and keeps
 * draining until the pipes close.
 */
export function __ntsc_cp_os_run_sync(file: string, args: string[], env: string[], cwd: string, modes: number[], search: boolean, input: string, timeoutMs: number, killSignal: number): __NtscCpSyncRun {
  const parent: number[] = [-1, -1, -1];
  const child: number[] = [];
  let index = 0;
  while (index < 3) {
    if (modes[index] === 0) {
      const pair = __ntsc_cp_os_socketpair();
      if (pair.length === 1) {
        let undo = 0;
        while (undo < index) {
          if (parent[undo]! >= 0) {
            __ntsc_cp_linux_close(parent[undo]!);
            __ntsc_cp_linux_close(child[undo]!);
          }
          undo += 1;
        }
        return { pid: pair[0]!, status: 0, signal: 0, timedOut: false, stdout: "", stderr: "" };
      }
      parent[index] = pair[0]!;
      __ntsc_array_push_native(child, pair[1]!);
    } else {
      __ntsc_array_push_native(child, modes[index]!);
    }
    index += 1;
  }
  const pid = __ntsc_cp_os_spawn(file, args, env, cwd, child, search);
  index = 0;
  while (index < 3) {
    if (parent[index]! >= 0) __ntsc_cp_linux_close(child[index]!);
    index += 1;
  }
  if (pid < 0) {
    index = 0;
    while (index < 3) {
      if (parent[index]! >= 0) __ntsc_cp_linux_close(parent[index]!);
      index += 1;
    }
    return { pid, status: 0, signal: 0, timedOut: false, stdout: "", stderr: "" };
  }
  const outputs = [new __ntsc_cp_linux_Bytes(), new __ntsc_cp_linux_Bytes()];
  let pending = input;
  index = 0;
  while (index < 3) {
    if (parent[index]! >= 0) __ntsc_cp_linux_nonblock(parent[index]!);
    index += 1;
  }
  if (parent[0]! >= 0 && pending.byteLength === 0) {
    __ntsc_cp_linux_close(parent[0]!);
    parent[0] = -1;
  }
  const started = __ntsc_cp_linux_clock_ns();
  let timedOut = false;
  const table = __ntsc_cp_linux_malloc(3 * 8);
  while (parent[0]! >= 0 || parent[1]! >= 0 || parent[2]! >= 0) {
    let count = 0;
    const order: number[] = [];
    index = 0;
    while (index < 3) {
      if (parent[index]! >= 0) {
        mem.writeI32(table, count * 8, parent[index]!);
        mem.writeI16(table, count * 8 + 4, index === 0 ? 4 : 1);
        mem.writeI16(table, count * 8 + 6, 0);
        __ntsc_array_push_native(order, index);
        count += 1;
      }
      index += 1;
    }
    let wait = -1;
    if (timeoutMs > 0 && !timedOut) {
      const elapsed = (__ntsc_cp_linux_clock_ns() - started) / 1000000;
      if (elapsed >= timeoutMs) {
        timedOut = true;
        __ntsc_cp_linux_kill(pid, killSignal);
      } else {
        wait = Math.ceil(timeoutMs - elapsed);
      }
    }
    if (__ntsc_cp_linux_poll(table, count, wait) <= 0) continue;
    let at = 0;
    while (at < count) {
      const revents = mem.readI16(table, at * 8 + 6);
      const slot = order[at]!;
      if (revents !== 0) {
        if (slot === 0) {
          const written = __ntsc_cp_linux_write(parent[0]!, pending, pending.byteLength);
          if (written > 0) pending = pending.byteSlice(written);
          if (pending.byteLength === 0 || (written < 0 && __ntsc_cp_linux_errno() !== __NTSC_CP_EAGAIN)) {
            __ntsc_cp_linux_close(parent[0]!);
            parent[0] = -1;
          }
        } else {
          const got = outputs[slot - 1]!.readFrom(parent[slot]!);
          if (got === 0 || (got < 0 && __ntsc_cp_linux_errno() !== __NTSC_CP_EAGAIN)) {
            __ntsc_cp_linux_close(parent[slot]!);
            parent[slot] = -1;
          }
        }
      }
      at += 1;
    }
  }
  __ntsc_cp_linux_free(table);
  const status = __ntsc_cp_os_wait(pid, true);
  return {
    pid,
    status: status.length > 0 && status[0]! >= 0 ? status[0]! : 0,
    signal: status.length > 1 && status[1]! > 0 ? status[1]! : 0,
    timedOut,
    stdout: outputs[0]!.take(),
    stderr: outputs[1]!.take(),
  };
}
