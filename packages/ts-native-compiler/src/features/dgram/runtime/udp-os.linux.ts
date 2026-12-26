/**
 * UDP constants and sockaddr layout of Linux (measured: musl on arm64; glibc
 * and the x86-64 ABI use the same numbers for everything below).
 */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_udp_linux = foreign.lib("c");
const __ntsc_udp_linux_errno_address = __ntsc_udp_linux.fn<() => ptr>("__errno_location");

export const __NTSC_UDP_SOCK_DGRAM = 2;
export const __NTSC_UDP_NONBLOCK = 0x800;
export const __NTSC_UDP_EAGAIN = 11;
export const __NTSC_UDP_EAFNOSUPPORT = 97;
export const __NTSC_UDP_SOL_SOCKET = 1;
export const __NTSC_UDP_SO_REUSE = 2;
export const __NTSC_UDP_SO_SNDBUF = 7;
export const __NTSC_UDP_SO_RCVBUF = 8;
export const __NTSC_UDP_AF_INET6 = 10;

export function __ntsc_udp_os_errno(): number {
  return mem.readI32(__ntsc_udp_linux_errno_address(), 0);
}

/** sockaddr_in: sin_family (two bytes), port and address in network order. */
export function __ntsc_udp_os_write_ipv4(address: ptr, ip: number, port: number): void {
  mem.fill(address, 0, 16);
  mem.writeU16(address, 0, 2);
  mem.writeU8(address, 2, (port >> 8) & 255);
  mem.writeU8(address, 3, port & 255);
  mem.writeU8(address, 4, (ip >> 24) & 255);
  mem.writeU8(address, 5, (ip >> 16) & 255);
  mem.writeU8(address, 6, (ip >> 8) & 255);
  mem.writeU8(address, 7, ip & 255);
}

/** sockaddr_in6: sin6_family (two bytes), port, flowinfo, the 16 address bytes, scope id. */
export function __ntsc_udp_os_write_ipv6(address: ptr, bytes: number[], port: number): void {
  mem.fill(address, 0, 28);
  mem.writeU16(address, 0, 10);
  mem.writeU8(address, 2, (port >> 8) & 255);
  mem.writeU8(address, 3, port & 255);
  let index = 0;
  while (index < 16) {
    mem.writeU8(address, 8 + index, bytes[index]!);
    index += 1;
  }
}

/** The address family of a sockaddr (its first two bytes). */
export function __ntsc_udp_os_family(address: ptr): number {
  return mem.readU16(address, 0);
}

/** libuv's name of an errno of the system (what a datagram socket reports). */
export function __ntsc_udp_os_code(errno: number): string {
  if (errno === 1) return "EPERM";
  if (errno === 2) return "ENOENT";
  if (errno === 9) return "EBADF";
  if (errno === 12) return "ENOMEM";
  if (errno === 13) return "EACCES";
  if (errno === 22) return "EINVAL";
  if (errno === 24) return "EMFILE";
  if (errno === 89) return "EDESTADDRREQ";
  if (errno === 90) return "EMSGSIZE";
  if (errno === 97) return "EAFNOSUPPORT";
  if (errno === 98) return "EADDRINUSE";
  if (errno === 99) return "EADDRNOTAVAIL";
  if (errno === 100) return "ENETDOWN";
  if (errno === 101) return "ENETUNREACH";
  if (errno === 105) return "ENOBUFS";
  if (errno === 107) return "ENOTCONN";
  if (errno === 111) return "ECONNREFUSED";
  if (errno === 113) return "EHOSTUNREACH";
  if (errno === 125) return "ECANCELED";
  return "EIO";
}

/** ECANCELED of the system: a send that was still queued when its socket closed. */
export function __ntsc_udp_os_ecanceled(): number {
  return 125;
}
