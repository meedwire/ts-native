/** Targets without a TCP platform file: sockets are not implemented there yet. */
import type { ptr } from "native:ffi";

export const __NTSC_TCP_NONBLOCK = 0;
export const __NTSC_TCP_EAGAIN = -1;
export const __NTSC_TCP_EINPROGRESS = -1;
export const __NTSC_TCP_SOL_SOCKET = 0;
export const __NTSC_TCP_SO_REUSEADDR = 0;
/** SO_REUSEPORT (listen({ reusePort })); 0 where it is not available. */
export const __NTSC_TCP_SO_REUSEPORT = 0;
export const __NTSC_TCP_SO_ERROR = 0;
export const __NTSC_TCP_SO_NOSIGPIPE = 0;
export const __NTSC_TCP_SEND_FLAGS = 0;
export const __NTSC_TCP_EADDRINUSE = -1;
export const __NTSC_TCP_ECONNREFUSED = -1;
export const __NTSC_TCP_ECONNRESET = -1;
export const __NTSC_TCP_EPIPE = -1;
/** setNoDelay / setKeepAlive: IPPROTO_TCP, TCP_NODELAY, SO_KEEPALIVE and the seconds idle before the first probe; ENOTSOCK of listen({ fd }). */
export const __NTSC_TCP_IPPROTO_TCP = 0;
export const __NTSC_TCP_TCP_NODELAY = 0;
export const __NTSC_TCP_SO_KEEPALIVE = 0;
export const __NTSC_TCP_KEEPIDLE = 0;
export const __NTSC_TCP_KEEPINTVL = 0;
export const __NTSC_TCP_KEEPCNT = 0;
export const __NTSC_TCP_ENOTSOCK = -1;

export function __ntsc_tcp_os_errno(): number {
  return 0;
}

export function __ntsc_tcp_os_write_ipv4(_address: ptr, _ip: number, _port: number): void {
  throw new Error("native:process: TCP não implementado nesta plataforma");
}

export const __NTSC_TCP_AF_INET6 = 0;
export const __NTSC_TCP_IPPROTO_IPV6 = 0;
export const __NTSC_TCP_IPV6_V6ONLY = 0;

export function __ntsc_tcp_os_write_ipv6(_address: ptr, _bytes: number[], _port: number): void {
  throw new Error("native:process: TCP não implementado nesta plataforma");
}

export function __ntsc_tcp_os_family(_address: ptr): number {
  return 0;
}

/** SO_LINGER: with l_onoff 1 and l_linger 0, close sends RST (Node's socket.resetAndDestroy). */
export const __NTSC_TCP_SO_LINGER = 0;

export const __NTSC_TCP_AF_UNIX = 0;
export const __NTSC_TCP_ENAMETOOLONG = 36;

export function __ntsc_tcp_os_write_unix(_address: ptr, _path: string): number {
  return -1;
}

export function __ntsc_tcp_os_ai_addrconfig(): number {
  return 0;
}

export function __ntsc_tcp_os_ai_v4mapped(): number {
  return 0;
}

export function __ntsc_tcp_os_ai_all(): number {
  return 0;
}

export function __ntsc_tcp_os_addrinfo_addr_offset(): number {
  return 0;
}

export function __ntsc_tcp_os_addrinfo_next_offset(): number {
  return 0;
}

export function __ntsc_tcp_os_eai_name(_status: number): string {
  return "EAI_FAIL";
}

/** ETIMEDOUT of the system: an autoSelectFamily attempt that did not finish in time. */
export function __ntsc_tcp_os_etimedout(): number {
  return 0;
}
