/**
 * UDP constants and sockaddr layout of Darwin, from the SDK headers (sys/socket.h, sys/errno.h, netinet6/in6.h, sys/fcntl.h).
 */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_udp_darwin = foreign.lib("c");
const __ntsc_udp_darwin_errno_address = __ntsc_udp_darwin.fn<() => ptr>("___error");

export const __NTSC_UDP_SOCK_DGRAM = 2;
export const __NTSC_UDP_NONBLOCK = 4;
export const __NTSC_UDP_EAGAIN = 35;
export const __NTSC_UDP_EAFNOSUPPORT = 47;
export const __NTSC_UDP_SOL_SOCKET = 0xffff;
/** SO_REUSEPORT, as in Node: with SO_REUSEADDR alone Darwin refuses a second socket at the same address. */
export const __NTSC_UDP_SO_REUSE = 0x200;
export const __NTSC_UDP_SO_SNDBUF = 0x1001;
export const __NTSC_UDP_SO_RCVBUF = 0x1002;
export const __NTSC_UDP_AF_INET6 = 30;

export function __ntsc_udp_os_errno(): number {
  return mem.readI32(__ntsc_udp_darwin_errno_address(), 0);
}

/** sockaddr_in: sin_len, sin_family (one byte each), port and address in network order. */
export function __ntsc_udp_os_write_ipv4(address: ptr, ip: number, port: number): void {
  mem.fill(address, 0, 16);
  mem.writeU8(address, 0, 16);
  mem.writeU8(address, 1, 2);
  mem.writeU8(address, 2, (port >> 8) & 255);
  mem.writeU8(address, 3, port & 255);
  mem.writeU8(address, 4, (ip >> 24) & 255);
  mem.writeU8(address, 5, (ip >> 16) & 255);
  mem.writeU8(address, 6, (ip >> 8) & 255);
  mem.writeU8(address, 7, ip & 255);
}

/** sockaddr_in6: sin6_len, sin6_family (one byte each), port, flowinfo, the 16 address bytes, scope id. */
export function __ntsc_udp_os_write_ipv6(address: ptr, bytes: number[], port: number): void {
  mem.fill(address, 0, 28);
  mem.writeU8(address, 0, 28);
  mem.writeU8(address, 1, 30);
  mem.writeU8(address, 2, (port >> 8) & 255);
  mem.writeU8(address, 3, port & 255);
  let index = 0;
  while (index < 16) {
    mem.writeU8(address, 8 + index, bytes[index]!);
    index += 1;
  }
}

/** The address family of a sockaddr (its second byte on Darwin). */
export function __ntsc_udp_os_family(address: ptr): number {
  return mem.readU8(address, 1);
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
  if (errno === 39) return "EDESTADDRREQ";
  if (errno === 40) return "EMSGSIZE";
  if (errno === 47) return "EAFNOSUPPORT";
  if (errno === 48) return "EADDRINUSE";
  if (errno === 49) return "EADDRNOTAVAIL";
  if (errno === 50) return "ENETDOWN";
  if (errno === 51) return "ENETUNREACH";
  if (errno === 55) return "ENOBUFS";
  if (errno === 57) return "ENOTCONN";
  if (errno === 61) return "ECONNREFUSED";
  if (errno === 65) return "EHOSTUNREACH";
  if (errno === 89) return "ECANCELED";
  return "EIO";
}

/** ECANCELED of the system: a send that was still queued when its socket closed. */
export function __ntsc_udp_os_ecanceled(): number {
  return 89;
}
