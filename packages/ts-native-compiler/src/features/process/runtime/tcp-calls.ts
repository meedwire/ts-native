/**
 * The socket calls of tcp.ts by the C library of macOS, iOS, Linux and Android; the same names over
 * Winsock are in tcp-calls.windows.ts.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";

const __ntsc_tcp_libc = foreign.lib("c");
export const __ntsc_tcp_socket = __ntsc_tcp_libc.fn<(domain: i32, type: i32, protocol: i32) => i32>("socket");
export const __ntsc_tcp_bind = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("bind");
export const __ntsc_tcp_listen_os = __ntsc_tcp_libc.fn<(fd: i32, backlog: i32) => i32>("listen");
export const __ntsc_tcp_accept_os = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("accept");
export const __ntsc_tcp_connect_os = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("connect");
export const __ntsc_tcp_recv = __ntsc_tcp_libc.fn<(fd: i32, buffer: ptr, size: usize, flags: i32) => isize>("recv");
export const __ntsc_tcp_read_os = __ntsc_tcp_libc.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
export const __ntsc_tcp_isatty = __ntsc_tcp_libc.fn<(fd: i32) => i32>("isatty");
export const __ntsc_tcp_lseek = __ntsc_tcp_libc.fn<(fd: i32, offset: isize, whence: i32) => isize>("lseek");
export const __ntsc_tcp_send = __ntsc_tcp_libc.fn<(fd: i32, text: utf8, size: usize, flags: i32) => isize>("send");
export const __ntsc_tcp_close_os = __ntsc_tcp_libc.fn<(fd: i32) => i32>("close");
export const __ntsc_tcp_shutdown_os = __ntsc_tcp_libc.fn<(fd: i32, how: i32) => i32>("shutdown");
export const __ntsc_tcp_unlink_os = __ntsc_tcp_libc.fn<(path: utf8) => i32>("unlink");
export const __ntsc_tcp_setsockopt = __ntsc_tcp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: i32) => i32>("setsockopt");
export const __ntsc_tcp_getsockopt = __ntsc_tcp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: ptr) => i32>("getsockopt");
export const __ntsc_tcp_getsockname = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getsockname");
export const __ntsc_tcp_getpeername = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getpeername");
export const __ntsc_tcp_get_flags = __ntsc_tcp_libc.fn<(fd: i32, command: i32) => i32>("fcntl", { variadicFixedArity: 2 });
export const __ntsc_tcp_set_flags = __ntsc_tcp_libc.fn<(fd: i32, command: i32, flags: i32) => i32>("fcntl", { variadicFixedArity: 2 });
export const __ntsc_tcp_malloc = __ntsc_tcp_libc.fn<(size: usize) => ptr>("malloc");
export const __ntsc_tcp_getaddrinfo = __ntsc_tcp_libc.fn<(node: utf8, service: ptr, hints: ptr, result: ptr) => i32>("getaddrinfo");
export const __ntsc_tcp_freeaddrinfo = __ntsc_tcp_libc.fn<(info: ptr) => void>("freeaddrinfo");
export const __ntsc_tcp_free = __ntsc_tcp_libc.fn<(address: ptr) => void>("free");
