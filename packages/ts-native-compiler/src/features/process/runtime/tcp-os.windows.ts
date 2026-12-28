/**
 * TCP constants, sockaddr layout and error numbers of Windows (winsock2.h, ws2tcpip.h). The numbers of the
 * errors are libuv's (uv/errno.h), as Node gives them there: ECONNREFUSED is 4078, and `error.errno` -4078.
 */
import { foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_tcp_windows = foreign.lib("ws2_32");
const __ntsc_tcp_windows_error = __ntsc_tcp_windows.fn<() => i32>("WSAGetLastError");

/** Any bit: the mode is not in the flags of a descriptor here (tcp-calls.windows.ts). */
export const __NTSC_TCP_NONBLOCK = 1;
/** WSAEWOULDBLOCK says both that there is nothing to do now and that a connection started. */
export const __NTSC_TCP_EAGAIN = 4088;
export const __NTSC_TCP_EINPROGRESS = 4088;
export const __NTSC_TCP_SOL_SOCKET = 0xffff;
/** Never set, as in libuv: here it lets another program take a port in use, and a port just closed is free without it. */
export const __NTSC_TCP_SO_REUSEADDR = 0;
/** SO_REUSEPORT (listen({ reusePort })); 0 where it is not available. */
export const __NTSC_TCP_SO_REUSEPORT = 0;
export const __NTSC_TCP_SO_ERROR = 0x1007;
export const __NTSC_TCP_SO_NOSIGPIPE = 0;
export const __NTSC_TCP_SEND_FLAGS = 0;
export const __NTSC_TCP_EADDRINUSE = 4091;
export const __NTSC_TCP_ECONNREFUSED = 4078;
export const __NTSC_TCP_ECONNRESET = 4077;
export const __NTSC_TCP_EPIPE = 4047;
/** setNoDelay / setKeepAlive: IPPROTO_TCP, TCP_NODELAY, SO_KEEPALIVE and the seconds idle before the first probe; ENOTSOCK of listen({ fd }). */
export const __NTSC_TCP_IPPROTO_TCP = 6;
export const __NTSC_TCP_TCP_NODELAY = 1;
export const __NTSC_TCP_SO_KEEPALIVE = 8;
/** The three times came with Windows 10 1709; before it the call fails and the system's own times stay. */
export const __NTSC_TCP_KEEPIDLE = 3;
export const __NTSC_TCP_KEEPINTVL = 17;
export const __NTSC_TCP_KEEPCNT = 16;
export const __NTSC_TCP_ENOTSOCK = 4050;

/** A code of Winsock by the number of libuv; EIO for the ones without a name here. */
export function __ntsc_tcp_windows_errno(code: number): number {
  if (code === 10035) return 4088; // WSAEWOULDBLOCK: EAGAIN
  if (code === 10061) return 4078; // WSAECONNREFUSED
  // WSAECONNABORTED is how the system tells of a connection the other end broke; libuv reads it as ECONNRESET, "to be consistent with Unix".
  if (code === 10054 || code === 10053) return 4077; // WSAECONNRESET
  if (code === 10060) return 4039; // WSAETIMEDOUT
  if (code === 10065) return 4073; // WSAEHOSTUNREACH
  if (code === 10051) return 4062; // WSAENETUNREACH
  if (code === 10050) return 4063; // WSAENETDOWN
  if (code === 10058) return 4047; // WSAESHUTDOWN: EPIPE
  if (code === 10057) return 4053; // WSAENOTCONN
  if (code === 10048) return 4091; // WSAEADDRINUSE
  if (code === 10049) return 4090; // WSAEADDRNOTAVAIL
  if (code === 10013) return 4092; // WSAEACCES
  if (code === 10022) return 4071; // WSAEINVAL
  if (code === 10038) return 4050; // WSAENOTSOCK
  if (code === 10047) return 4089; // WSAEAFNOSUPPORT
  if (code === 10024) return 4066; // WSAEMFILE
  if (code === 10055) return 4060; // WSAENOBUFS
  return 4070;
}

let __ntsc_tcp_windows_kept = 0;

/**
 * The result of a bind or connect, with its error kept: tcp.ts frees the address before it asks, and here the error of a socket is in the
 * same place as the one of any other call of the system.
 */
export function __ntsc_tcp_windows_keep(result: number): number {
  if (result !== 0) __ntsc_tcp_windows_kept = __ntsc_tcp_windows_error();
  return result;
}

export function __ntsc_tcp_os_errno(): number {
  const code = __ntsc_tcp_windows_kept !== 0 ? __ntsc_tcp_windows_kept : __ntsc_tcp_windows_error();
  __ntsc_tcp_windows_kept = 0;
  return __ntsc_tcp_windows_errno(code);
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

export const __NTSC_TCP_AF_INET6 = 23;
export const __NTSC_TCP_IPPROTO_IPV6 = 41;
export const __NTSC_TCP_IPV6_V6ONLY = 27;

/** sockaddr_in6: sin6_family (two bytes), port, flowinfo, the 16 address bytes, scope id. */
export function __ntsc_tcp_os_write_ipv6(address: ptr, bytes: number[], port: number): void {
  mem.fill(address, 0, 28);
  mem.writeU16(address, 0, __NTSC_TCP_AF_INET6);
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
export const __NTSC_TCP_SO_LINGER = 0x80;

/** A path is a named pipe in Node for Windows, which is not a socket: not here yet. */
export const __NTSC_TCP_AF_UNIX = 0;
export const __NTSC_TCP_ENAMETOOLONG = 4064;

export function __ntsc_tcp_os_write_unix(_address: ptr, _path: string): number {
  return -1;
}

// getaddrinfo: the hints flags, and struct addrinfo (ai_flags, ai_family, ai_socktype, ai_protocol,
// ai_addrlen of eight bytes, ai_canonname, ai_addr, ai_next).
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
  return 32;
}

export function __ntsc_tcp_os_addrinfo_next_offset(): number {
  return 40;
}

/** A getaddrinfo status (a code of Winsock) as libuv names it. */
export function __ntsc_tcp_os_eai_name(status: number): string {
  if (status === 11001) return "EAI_NONAME"; // WSAHOST_NOT_FOUND
  if (status === 11002) return "EAI_AGAIN"; // WSATRY_AGAIN
  if (status === 11004) return "EAI_NODATA"; // WSANO_DATA
  if (status === 10022) return "EAI_BADFLAGS"; // WSAEINVAL
  if (status === 10047) return "EAI_FAMILY"; // WSAEAFNOSUPPORT
  if (status === 10044) return "EAI_SOCKTYPE"; // WSAESOCKTNOSUPPORT
  if (status === 10109) return "EAI_SERVICE"; // WSATYPE_NOT_FOUND
  if (status === 8) return "EAI_MEMORY"; // WSA_NOT_ENOUGH_MEMORY
  return "EAI_FAIL";
}

/** ETIMEDOUT of the system: an autoSelectFamily attempt that did not finish in time. */
export function __ntsc_tcp_os_etimedout(): number {
  return 4039;
}
