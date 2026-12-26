/**
 * Non-blocking UDP over the POSIX socket API, for native:dgram on the event
 * loop of native:process (`__ntsc_loop_watch`, the one the TCP layer uses).
 *
 * Results: a descriptor or count >= 0; -1 would block; -2 failed, with the
 * errno in `__ntsc_udp_last_error()`.
 *
 * Invariants:
 * - a descriptor belongs to the Socket that opened it, which unwatches it and
 *   closes it exactly once;
 * - one block is allocated on the first open and lives as long as the process:
 *   the 64 KiB receive buffer, the peer sockaddr, the destination sockaddr and
 *   a socklen/option cell. A datagram is read into the receive buffer and
 *   copied out (`__ntsc_udp_recv_address()`) before the next read, so one
 *   buffer serves every socket; nothing is allocated per packet here.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_tcp_format_ipv6, __ntsc_tcp_parse_ipv4, __ntsc_tcp_parse_ipv6 } from "native:process";
import {
  __NTSC_UDP_AF_INET6,
  __NTSC_UDP_EAFNOSUPPORT,
  __NTSC_UDP_EAGAIN,
  __NTSC_UDP_NONBLOCK,
  __NTSC_UDP_SOCK_DGRAM,
  __NTSC_UDP_SOL_SOCKET,
  __NTSC_UDP_SO_RCVBUF,
  __NTSC_UDP_SO_REUSE,
  __NTSC_UDP_SO_SNDBUF,
  __ntsc_udp_os_code,
  __ntsc_udp_os_ecanceled,
  __ntsc_udp_os_errno,
  __ntsc_udp_os_family,
  __ntsc_udp_os_write_ipv4,
  __ntsc_udp_os_write_ipv6,
} from "./udp-os.ts";

const __ntsc_udp_libc = foreign.lib("c");
const __ntsc_udp_socket = __ntsc_udp_libc.fn<(domain: i32, type: i32, protocol: i32) => i32>("socket");
const __ntsc_udp_bind_os = __ntsc_udp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("bind");
const __ntsc_udp_connect_os = __ntsc_udp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("connect");
const __ntsc_udp_recvfrom = __ntsc_udp_libc.fn<(fd: i32, buffer: ptr, size: usize, flags: i32, address: ptr, length: ptr) => isize>("recvfrom");
const __ntsc_udp_sendto = __ntsc_udp_libc.fn<(fd: i32, buffer: ptr, size: usize, flags: i32, address: ptr, length: i32) => isize>("sendto");
const __ntsc_udp_close_os = __ntsc_udp_libc.fn<(fd: i32) => i32>("close");
const __ntsc_udp_setsockopt = __ntsc_udp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: i32) => i32>("setsockopt");
const __ntsc_udp_getsockopt = __ntsc_udp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: ptr) => i32>("getsockopt");
const __ntsc_udp_getsockname = __ntsc_udp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getsockname");
const __ntsc_udp_getpeername = __ntsc_udp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getpeername");
const __ntsc_udp_get_flags = __ntsc_udp_libc.fn<(fd: i32, command: i32) => i32>("fcntl", { variadicFixedArity: 2 });
const __ntsc_udp_set_flags = __ntsc_udp_libc.fn<(fd: i32, command: i32, flags: i32) => i32>("fcntl", { variadicFixedArity: 2 });
const __ntsc_udp_malloc = __ntsc_udp_libc.fn<(size: usize) => ptr>("malloc");

const __NTSC_UDP_AF_INET = 2;
const __NTSC_UDP_F_GETFL = 3;
const __NTSC_UDP_F_SETFL = 4;

// Layout of the block: receive buffer, peer sockaddr, destination sockaddr, int cell.
const __NTSC_UDP_RECV_SIZE = 65536;
const __NTSC_UDP_PEER_AT = 65536;
const __NTSC_UDP_DEST_AT = 65536 + 128;
const __NTSC_UDP_CELL_AT = 65536 + 256;
const __NTSC_UDP_BLOCK_SIZE = 65536 + 256 + 16;

let __ntsc_udp_block = 0;
let __ntsc_udp_error = 0;

function __ntsc_udp_base(): number {
  if (__ntsc_udp_block === 0) __ntsc_udp_block = mem.addr(__ntsc_udp_malloc(__NTSC_UDP_BLOCK_SIZE));
  return __ntsc_udp_block;
}

function __ntsc_udp_fail(): number {
  __ntsc_udp_error = __ntsc_udp_os_errno();
  return -2;
}

function __ntsc_udp_fail_with(errno: number): number {
  __ntsc_udp_error = errno;
  return -2;
}

/** The errno of the last failed call. */
export function __ntsc_udp_last_error(): number {
  return __ntsc_udp_error;
}

/** libuv's name of an errno (`EADDRINUSE`, `EMSGSIZE`...). */
export function __ntsc_udp_error_code(errno: number): string {
  return __ntsc_udp_os_code(errno);
}

/** The errno a send still queued at close reports. */
export function __ntsc_udp_canceled(): number {
  return __ntsc_udp_os_ecanceled();
}

/** EBADF of every supported system (a descriptor that was never opened). */
export function __ntsc_udp_ebadf(): number {
  return 9;
}

/** A non-blocking UDP socket (IPv6 when `v6`); -2 on failure. */
export function __ntsc_udp_open(v6: boolean): number {
  if (__NTSC_UDP_SOCK_DGRAM === 0 || (v6 && __NTSC_UDP_AF_INET6 === 0)) return __ntsc_udp_fail_with(__NTSC_UDP_EAFNOSUPPORT);
  const fd = __ntsc_udp_socket(v6 ? __NTSC_UDP_AF_INET6 : __NTSC_UDP_AF_INET, __NTSC_UDP_SOCK_DGRAM, 0);
  if (fd < 0) return __ntsc_udp_fail();
  const flags = __ntsc_udp_get_flags(fd, __NTSC_UDP_F_GETFL);
  __ntsc_udp_set_flags(fd, __NTSC_UDP_F_SETFL, flags | __NTSC_UDP_NONBLOCK);
  return fd;
}

function __ntsc_udp_set_int(fd: number, level: number, name: number, value: number): number {
  const cell = __ntsc_udp_base() + __NTSC_UDP_CELL_AT;
  mem.writeI32(cell, 0, value);
  return __ntsc_udp_setsockopt(fd, level, name, cell, 4);
}

/** Fills the destination sockaddr with `host`:`port`; its length, or -1 when `host` is not an address of that family. */
function __ntsc_udp_fill(v6: boolean, host: string, port: number): number {
  const dest = __ntsc_udp_base() + __NTSC_UDP_DEST_AT;
  if (v6) {
    const bytes = __ntsc_tcp_parse_ipv6(host);
    if (bytes === null) return -1;
    __ntsc_udp_os_write_ipv6(dest, bytes, port);
    return 28;
  }
  const ip = __ntsc_tcp_parse_ipv4(host);
  if (ip < 0) return -1;
  __ntsc_udp_os_write_ipv4(dest, ip, port);
  return 16;
}

/** Binds `fd` to the numeric address `host`:`port` (shared first when `reuseAddr`: without it a second bind of the port fails, as in Node); 0, or -2. */
export function __ntsc_udp_bind(fd: number, v6: boolean, host: string, port: number, reuseAddr: boolean): number {
  if (reuseAddr) __ntsc_udp_set_int(fd, __NTSC_UDP_SOL_SOCKET, __NTSC_UDP_SO_REUSE, 1);
  const length = __ntsc_udp_fill(v6, host, port);
  if (length < 0) return __ntsc_udp_fail_with(22);
  if (__ntsc_udp_bind_os(fd, __ntsc_udp_base() + __NTSC_UDP_DEST_AT, length) !== 0) return __ntsc_udp_fail();
  return 0;
}

/** Sets the default destination of a datagram socket; 0, or -2. */
export function __ntsc_udp_connect(fd: number, v6: boolean, host: string, port: number): number {
  const length = __ntsc_udp_fill(v6, host, port);
  if (length < 0) return __ntsc_udp_fail_with(22);
  if (__ntsc_udp_connect_os(fd, __ntsc_udp_base() + __NTSC_UDP_DEST_AT, length) !== 0) return __ntsc_udp_fail();
  return 0;
}

/** Forgets the default destination (connect to AF_UNSPEC, as libuv does; Darwin answers EAFNOSUPPORT and still disconnects). */
export function __ntsc_udp_disconnect(fd: number): number {
  const dest = __ntsc_udp_base() + __NTSC_UDP_DEST_AT;
  mem.fill(dest, 0, 16);
  if (__ntsc_udp_connect_os(fd, dest, 16) === 0) return 0;
  const errno = __ntsc_udp_os_errno();
  if (errno === __NTSC_UDP_EAFNOSUPPORT) return 0;
  return __ntsc_udp_fail_with(errno);
}

/**
 * Sends `length` bytes at `data` (a datagram: an empty one is sent as well) to
 * `host`:`port`, or to the connected destination when `host` is empty. The bytes
 * sent, -1 would block, -2 failed.
 */
export function __ntsc_udp_send(fd: number, v6: boolean, data: number, length: number, host: string, port: number): number {
  let destination = 0;
  let destinationLength = 0;
  if (host.byteLength > 0) {
    destinationLength = __ntsc_udp_fill(v6, host, port);
    if (destinationLength < 0) return __ntsc_udp_fail_with(22);
    destination = __ntsc_udp_base() + __NTSC_UDP_DEST_AT;
  }
  const sent = __ntsc_udp_sendto(fd, data, length, 0, destination, destinationLength);
  if (sent >= 0) return sent;
  const errno = __ntsc_udp_os_errno();
  if (errno === __NTSC_UDP_EAGAIN) return -1;
  return __ntsc_udp_fail_with(errno);
}

/**
 * Reads one datagram into the shared receive buffer and the sender into the peer
 * sockaddr: its size (0 is a datagram of no bytes, not an end), -1 when none is
 * waiting, -2 failed.
 */
export function __ntsc_udp_recv(fd: number): number {
  const base = __ntsc_udp_base();
  mem.writeI32(base + __NTSC_UDP_CELL_AT, 0, 128);
  const count = __ntsc_udp_recvfrom(fd, base, __NTSC_UDP_RECV_SIZE, 0, base + __NTSC_UDP_PEER_AT, base + __NTSC_UDP_CELL_AT);
  if (count >= 0) return count;
  const errno = __ntsc_udp_os_errno();
  if (errno === __NTSC_UDP_EAGAIN) return -1;
  return __ntsc_udp_fail_with(errno);
}

/** Where the last datagram is: valid until the next `__ntsc_udp_recv`. */
export function __ntsc_udp_recv_address(): number {
  return __ntsc_udp_base();
}

/** Reads the local (or connected) end of `fd` into the peer sockaddr; false when it has none (the errno is set). */
export function __ntsc_udp_name(fd: number, peer: boolean): boolean {
  const base = __ntsc_udp_base();
  mem.writeI32(base + __NTSC_UDP_CELL_AT, 0, 128);
  const address = base + __NTSC_UDP_PEER_AT;
  const length = base + __NTSC_UDP_CELL_AT;
  const result = peer ? __ntsc_udp_getpeername(fd, address, length) : __ntsc_udp_getsockname(fd, address, length);
  if (result === 0) return true;
  __ntsc_udp_fail();
  return false;
}

function __ntsc_udp_peer(): number {
  return __ntsc_udp_base() + __NTSC_UDP_PEER_AT;
}

function __ntsc_udp_peer_v6(): boolean {
  return __NTSC_UDP_AF_INET6 !== 0 && __ntsc_udp_os_family(__ntsc_udp_peer()) === __NTSC_UDP_AF_INET6;
}

/** "IPv4" or "IPv6": the family of the peer sockaddr. */
export function __ntsc_udp_peer_family(): string {
  return __ntsc_udp_peer_v6() ? "IPv6" : "IPv4";
}

/** The port of the peer sockaddr (network order in memory, same place for both families). */
export function __ntsc_udp_peer_port(): number {
  const address = __ntsc_udp_peer();
  return mem.readU8(address, 2) * 256 + mem.readU8(address, 3);
}

/** The address of the peer sockaddr as text (RFC 5952 for IPv6, as Node prints it). */
export function __ntsc_udp_peer_address(): string {
  const address = __ntsc_udp_peer();
  if (!__ntsc_udp_peer_v6()) {
    return "" + mem.readU8(address, 4) + "." + mem.readU8(address, 5) + "." + mem.readU8(address, 6) + "." + mem.readU8(address, 7);
  }
  const bytes: number[] = [];
  let index = 0;
  while (index < 16) {
    bytes.push(mem.readU8(address, 8 + index));
    index += 1;
  }
  return __ntsc_tcp_format_ipv6(bytes);
}

/** SO_RCVBUF/SO_SNDBUF: sets `size` when it is positive, then returns what the kernel reports (Linux reports twice what was set); -2 on failure. */
export function __ntsc_udp_buffer_size(fd: number, receive: boolean, size: number): number {
  const name = receive ? __NTSC_UDP_SO_RCVBUF : __NTSC_UDP_SO_SNDBUF;
  if (size > 0 && __ntsc_udp_set_int(fd, __NTSC_UDP_SOL_SOCKET, name, size) !== 0) return __ntsc_udp_fail();
  const base = __ntsc_udp_base();
  const cell = base + __NTSC_UDP_CELL_AT;
  mem.writeI32(cell, 0, 0);
  mem.writeI32(cell, 8, 4);
  if (__ntsc_udp_getsockopt(fd, __NTSC_UDP_SOL_SOCKET, name, cell, cell + 8) !== 0) return __ntsc_udp_fail();
  return mem.readI32(cell, 0);
}

export function __ntsc_udp_close(fd: number): void {
  __ntsc_udp_close_os(fd);
}
