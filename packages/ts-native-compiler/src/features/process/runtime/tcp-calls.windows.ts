/**
 * The calls of tcp-calls.ts on Windows: Winsock by the same names, arguments and results, so tcp.ts is one for every
 * system. A SOCKET is a pointer-sized handle whose value fits 32 bits; the invalid one, all ones, is read as -1.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_process_os_serve_sockets } from "./platform.windows.ts";
import { __NTSC_TCP_SO_ERROR, __NTSC_TCP_SO_LINGER, __NTSC_TCP_SOL_SOCKET, __ntsc_tcp_os_ai_addrconfig, __ntsc_tcp_windows_errno, __ntsc_tcp_windows_keep } from "./tcp-os.windows.ts";

const __ntsc_tcp_winsock = foreign.lib("ws2_32");
const __ntsc_tcp_winsock_startup = __ntsc_tcp_winsock.fn<(version: u32, data: ptr) => i32>("WSAStartup");
const __ntsc_tcp_winsock_socket = __ntsc_tcp_winsock.fn<(domain: i32, type: i32, protocol: i32) => isize>("socket");
const __ntsc_tcp_winsock_bind = __ntsc_tcp_winsock.fn<(fd: isize, address: ptr, length: i32) => i32>("bind");
export const __ntsc_tcp_listen_os = __ntsc_tcp_winsock.fn<(fd: isize, backlog: i32) => i32>("listen");
export const __ntsc_tcp_accept_os = __ntsc_tcp_winsock.fn<(fd: isize, address: ptr, length: ptr) => isize>("accept");
const __ntsc_tcp_winsock_connect = __ntsc_tcp_winsock.fn<(fd: isize, address: ptr, length: i32) => i32>("connect");
export const __ntsc_tcp_recv = __ntsc_tcp_winsock.fn<(fd: isize, buffer: ptr, size: i32, flags: i32) => i32>("recv");
export const __ntsc_tcp_send = __ntsc_tcp_winsock.fn<(fd: isize, text: utf8, size: i32, flags: i32) => i32>("send");
export const __ntsc_tcp_close_os = __ntsc_tcp_winsock.fn<(fd: isize) => i32>("closesocket");
export const __ntsc_tcp_shutdown_os = __ntsc_tcp_winsock.fn<(fd: isize, how: i32) => i32>("shutdown");
const __ntsc_tcp_winsock_set_option = __ntsc_tcp_winsock.fn<(fd: isize, level: i32, name: i32, value: ptr, length: i32) => i32>("setsockopt");
const __ntsc_tcp_winsock_get_option = __ntsc_tcp_winsock.fn<(fd: isize, level: i32, name: i32, value: ptr, length: ptr) => i32>("getsockopt");
export const __ntsc_tcp_getsockname = __ntsc_tcp_winsock.fn<(fd: isize, address: ptr, length: ptr) => i32>("getsockname");
export const __ntsc_tcp_getpeername = __ntsc_tcp_winsock.fn<(fd: isize, address: ptr, length: ptr) => i32>("getpeername");
const __ntsc_tcp_winsock_control = __ntsc_tcp_winsock.fn<(fd: isize, command: i32, value: ptr) => i32>("ioctlsocket");
const __ntsc_tcp_winsock_select = __ntsc_tcp_winsock.fn<(count: i32, readable: ptr, writable: ptr, failed: ptr, time: ptr) => i32>("select");
const __ntsc_tcp_winsock_getaddrinfo = __ntsc_tcp_winsock.fn<(node: utf8, service: ptr, hints: ptr, result: ptr) => i32>("getaddrinfo");
export const __ntsc_tcp_freeaddrinfo = __ntsc_tcp_winsock.fn<(info: ptr) => void>("freeaddrinfo");
const __ntsc_tcp_crt = foreign.lib("c");
export const __ntsc_tcp_malloc = __ntsc_tcp_crt.fn<(size: usize) => ptr>("malloc");
export const __ntsc_tcp_free = __ntsc_tcp_crt.fn<(address: ptr) => void>("free");

/** FIONBIO, 0x8004667e as the signed `long` of ioctlsocket. */
const __NTSC_TCP_FIONBIO = -2147195266;
const __NTSC_TCP_SO_TYPE = 0x1008;
const __NTSC_TCP_POLLIN = 1;
const __NTSC_TCP_POLLOUT = 4;
const __NTSC_TCP_POLLERR = 8;

let __ntsc_tcp_winsock_on = false;

/** Winsock 2.2, once, before the first call: until then every one fails. If it does not start, the call says so (WSANOTINITIALISED). */
function __ntsc_tcp_winsock_start(): void {
  if (__ntsc_tcp_winsock_on) return;
  __ntsc_tcp_winsock_on = true;
  // WSADATA has 408 bytes.
  const data = __ntsc_tcp_malloc(512);
  __ntsc_tcp_winsock_startup(0x0202, data);
  __ntsc_tcp_free(data);
  __ntsc_process_os_serve_sockets(__ntsc_tcp_winsock_wait);
}

export function __ntsc_tcp_socket(domain: number, type: number, protocol: number): number {
  __ntsc_tcp_winsock_start();
  return __ntsc_tcp_winsock_socket(domain, type, protocol);
}

export function __ntsc_tcp_bind(fd: number, address: ptr, length: number): number {
  return __ntsc_tcp_windows_keep(__ntsc_tcp_winsock_bind(fd, address, length));
}

export function __ntsc_tcp_connect_os(fd: number, address: ptr, length: number): number {
  return __ntsc_tcp_windows_keep(__ntsc_tcp_winsock_connect(fd, address, length));
}

/** AI_ADDRCONFIG, which a connect() by name asks for, does not count the loopback here: with no network `localhost` would not exist. */
export function __ntsc_tcp_getaddrinfo(node: string, service: ptr, hints: ptr, result: ptr): number {
  __ntsc_tcp_winsock_start();
  if (node === "localhost") mem.writeI32(hints, 0, mem.readI32(hints, 0) & ~__ntsc_tcp_os_ai_addrconfig());
  return __ntsc_tcp_winsock_getaddrinfo(node, service, hints, result);
}

/** An option without a number here (0) is left alone; `struct linger` is two 16-bit numbers. */
export function __ntsc_tcp_setsockopt(fd: number, level: number, name: number, value: ptr, length: number): number {
  if (name === 0) return 0;
  return __ntsc_tcp_winsock_set_option(fd, level, name, value, name === __NTSC_TCP_SO_LINGER ? 4 : length);
}

/** SO_ERROR holds a code of Winsock: it goes out by the number the other errors have. */
export function __ntsc_tcp_getsockopt(fd: number, level: number, name: number, value: ptr, length: ptr): number {
  const result = __ntsc_tcp_winsock_get_option(fd, level, name, value, length);
  if (result === 0 && name === __NTSC_TCP_SO_ERROR) {
    const code = mem.readI32(value, 0);
    if (code !== 0) mem.writeI32(value, 0, __ntsc_tcp_windows_errno(code));
  }
  return result;
}

/** Whether `fd` is a socket: there are no flags to read. */
export function __ntsc_tcp_get_flags(fd: number, _command: number): number {
  __ntsc_tcp_winsock_start();
  const value = __ntsc_tcp_malloc(16);
  mem.writeI32(value, 8, 4);
  const result = __ntsc_tcp_winsock_get_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_TYPE, value, mem.addr(value) + 8);
  __ntsc_tcp_free(value);
  return result;
}

/** The one thing tcp.ts sets: the calls on `fd` stop waiting. */
export function __ntsc_tcp_set_flags(fd: number, _command: number, _flags: number): number {
  const on = __ntsc_tcp_malloc(8);
  mem.writeU32(on, 0, 1);
  const result = __ntsc_tcp_winsock_control(fd, __NTSC_TCP_FIONBIO, on);
  __ntsc_tcp_free(on);
  return result;
}

// The descriptors of the C library are not sockets, and only process.stdin and the paths of pipes, which do not exist here, use them.
export function __ntsc_tcp_isatty(_fd: number): number {
  return 0;
}

export function __ntsc_tcp_lseek(_fd: number, _offset: number, _whence: number): number {
  return -1;
}

export function __ntsc_tcp_read_os(_fd: number, _buffer: ptr, _size: number): number {
  return -1;
}

export function __ntsc_tcp_unlink_os(_path: string): number {
  return -1;
}

/** fd_set: how many (u32, then four bytes of padding), and the sockets. */
function __ntsc_tcp_winsock_put(set: number, fd: number): void {
  const count = mem.readU32(set, 0);
  mem.writeUsize(set, 8 + count * 8, fd);
  mem.writeU32(set, 0, count + 1);
}

function __ntsc_tcp_winsock_has(set: number, fd: number): boolean {
  const count = mem.readU32(set, 0);
  let index = 0;
  while (index < count) {
    if (mem.readUsize(set, 8 + index * 8) === fd) return true;
    index += 1;
  }
  return false;
}

/**
 * The loop's wait: `select`, with the results poll(2) gives. WSAPoll would never tell of a connection that failed before Windows 10
 * 2004; here it is in the third set. The size of a set is the program's (FD_SETSIZE is only the C header's).
 */
function __ntsc_tcp_winsock_wait(fds: number[], events: number[], readyFds: number[], readyEvents: number[], timeoutMs: number): number {
  const room = 8 + fds.length * 8;
  const sets = __ntsc_tcp_malloc(room * 3 + 8);
  const readable = mem.addr(sets);
  const writable = readable + room;
  const failed = writable + room;
  const time = failed + room;
  mem.writeU32(readable, 0, 0);
  mem.writeU32(writable, 0, 0);
  mem.writeU32(failed, 0, 0);
  let index = 0;
  while (index < fds.length) {
    if ((events[index]! & __NTSC_TCP_POLLIN) !== 0) __ntsc_tcp_winsock_put(readable, fds[index]!);
    if ((events[index]! & __NTSC_TCP_POLLOUT) !== 0) {
      __ntsc_tcp_winsock_put(writable, fds[index]!);
      __ntsc_tcp_winsock_put(failed, fds[index]!);
    }
    index += 1;
  }
  // timeval: seconds and microseconds, of 32 bits each.
  mem.writeI32(time, 0, Math.floor(timeoutMs / 1000));
  mem.writeI32(time, 4, (timeoutMs % 1000) * 1000);
  const ready = __ntsc_tcp_winsock_select(0, readable, writable, failed, timeoutMs < 0 ? 0 : time);
  index = 0;
  while (ready > 0 && index < fds.length) {
    const fd = fds[index]!;
    const happened = (__ntsc_tcp_winsock_has(readable, fd) ? __NTSC_TCP_POLLIN : 0) + (__ntsc_tcp_winsock_has(writable, fd) ? __NTSC_TCP_POLLOUT : 0) +
      (__ntsc_tcp_winsock_has(failed, fd) ? __NTSC_TCP_POLLERR : 0);
    if (happened !== 0) {
      __ntsc_array_push_native(readyFds, fd);
      __ntsc_array_push_native(readyEvents, happened);
    }
    index += 1;
  }
  __ntsc_tcp_free(sets);
  return readyFds.length;
}
