/** TCP constants and sockaddr layout of Android (bionic follows Linux). */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_tcp_android = foreign.lib("c");
const __ntsc_tcp_android_errno_address = __ntsc_tcp_android.fn<() => ptr>("__errno");

export const __NTSC_TCP_NONBLOCK = 0x800;
export const __NTSC_TCP_EAGAIN = 11;
export const __NTSC_TCP_EINPROGRESS = 115;
export const __NTSC_TCP_SOL_SOCKET = 1;
export const __NTSC_TCP_SO_REUSEADDR = 2;
/** SO_REUSEPORT (listen({ reusePort })); 0 where it is not available. */
export const __NTSC_TCP_SO_REUSEPORT = 15;
export const __NTSC_TCP_SO_ERROR = 4;
/** Linux suppresses SIGPIPE per send (MSG_NOSIGNAL); no socket option. */
export const __NTSC_TCP_SO_NOSIGPIPE = 0;
export const __NTSC_TCP_SEND_FLAGS = 0x4000;
export const __NTSC_TCP_EADDRINUSE = 98;
export const __NTSC_TCP_ECONNREFUSED = 111;
export const __NTSC_TCP_ECONNRESET = 104;
export const __NTSC_TCP_EPIPE = 32;
/** setNoDelay / setKeepAlive: IPPROTO_TCP, TCP_NODELAY, SO_KEEPALIVE and the seconds idle before the first probe; ENOTSOCK of listen({ fd }). */
export const __NTSC_TCP_IPPROTO_TCP = 6;
export const __NTSC_TCP_TCP_NODELAY = 1;
export const __NTSC_TCP_SO_KEEPALIVE = 9;
export const __NTSC_TCP_KEEPIDLE = 4;
export const __NTSC_TCP_KEEPINTVL = 5;
export const __NTSC_TCP_KEEPCNT = 6;
export const __NTSC_TCP_ENOTSOCK = 88;

export function __ntsc_tcp_os_errno(): number {
  return mem.readI32(__ntsc_tcp_android_errno_address(), 0);
}

/** sockaddr_in: sin_family (two bytes), port and address in network order. */
export function __ntsc_tcp_os_write_ipv4(address: ptr, ip: number, port: number): void {
  mem.fill(address, 0, 16);
  mem.writeU16(address, 0, 2);
  mem.writeU8(address, 2, (port >> 8) & 255);
  mem.writeU8(address, 3, port & 255);
  mem.writeU8(address, 4, (ip >> 24) & 255);
  mem.writeU8(address, 5, (ip >> 16) & 255);
  mem.writeU8(address, 6, (ip >> 8) & 255);
  mem.writeU8(address, 7, ip & 255);
}

export const __NTSC_TCP_AF_INET6 = 10;
export const __NTSC_TCP_IPPROTO_IPV6 = 41;
export const __NTSC_TCP_IPV6_V6ONLY = 26;

/** sockaddr_in6: sin6_family (two bytes), port, flowinfo, the 16 address bytes, scope id. */
export function __ntsc_tcp_os_write_ipv6(address: ptr, bytes: number[], port: number): void {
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
export function __ntsc_tcp_os_family(address: ptr): number {
  return mem.readU16(address, 0);
}

/** SO_LINGER: with l_onoff 1 and l_linger 0, close sends RST (Node's socket.resetAndDestroy). */
export const __NTSC_TCP_SO_LINGER = 13;

/** AF_UNIX: sockaddr_un is a 16-bit sun_family, then a 108-byte path. */
export const __NTSC_TCP_AF_UNIX = 1;
export const __NTSC_TCP_ENAMETOOLONG = 36;

/** Fills a sockaddr_un for `path`; its length, or -1 when the path does not fit. */
export function __ntsc_tcp_os_write_unix(address: ptr, path: string): number {
  if (path.byteLength > 107) return -1;
  mem.fill(address, 0, 110);
  mem.writeU8(address, 0, __NTSC_TCP_AF_UNIX);
  mem.writeU8(address, 1, 0);
  let index = 0;
  while (index < path.byteLength) {
    mem.writeU8(address, 2 + index, path.byteAt(index));
    index += 1;
  }
  return 2 + path.byteLength + 1;
}

// getaddrinfo (bionic): the hints flags, and struct addrinfo in BSD order
// (ai_flags, ai_family, ai_socktype, ai_protocol, ai_addrlen, ai_canonname,
// ai_addr, ai_next), the pointers after the four ints and the padded socklen_t.
// Functions, not constants: native:dns reads them while its module starts,
// which may be before this module's globals are set.
export function __ntsc_tcp_os_ai_addrconfig(): number {
  return 0x400;
}

export function __ntsc_tcp_os_ai_v4mapped(): number {
  return 0x800;
}

export function __ntsc_tcp_os_ai_all(): number {
  return 0x100;
}

export function __ntsc_tcp_os_addrinfo_addr_offset(): number {
  return 16 + 2 * mem.wordBytes();
}

export function __ntsc_tcp_os_addrinfo_next_offset(): number {
  return 16 + 3 * mem.wordBytes();
}

/** A getaddrinfo status (BSD numbering) as libuv names it. */
export function __ntsc_tcp_os_eai_name(status: number): string {
  if (status === 1) return "EAI_ADDRFAMILY";
  if (status === 2) return "EAI_AGAIN";
  if (status === 3) return "EAI_BADFLAGS";
  if (status === 4) return "EAI_FAIL";
  if (status === 5) return "EAI_FAMILY";
  if (status === 6) return "EAI_MEMORY";
  if (status === 7) return "EAI_NODATA";
  if (status === 8) return "EAI_NONAME";
  if (status === 9) return "EAI_SERVICE";
  if (status === 10) return "EAI_SOCKTYPE";
  if (status === 12) return "EAI_BADHINTS";
  if (status === 13) return "EAI_PROTOCOL";
  if (status === 14) return "EAI_OVERFLOW";
  return "EAI_FAIL";
}

/** ETIMEDOUT of the system: an autoSelectFamily attempt that did not finish in time. */
export function __ntsc_tcp_os_etimedout(): number {
  return 110;
}
