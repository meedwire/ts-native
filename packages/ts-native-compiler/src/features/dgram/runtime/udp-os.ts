/** Targets without a UDP platform file: datagram sockets are not implemented there. */
import type { ptr } from "native:ffi";

export const __NTSC_UDP_SOCK_DGRAM = 0;
export const __NTSC_UDP_NONBLOCK = 0;
export const __NTSC_UDP_EAGAIN = -1;
export const __NTSC_UDP_EAFNOSUPPORT = -1;
export const __NTSC_UDP_SOL_SOCKET = 0;
export const __NTSC_UDP_SO_REUSE = 0;
export const __NTSC_UDP_SO_SNDBUF = 0;
export const __NTSC_UDP_SO_RCVBUF = 0;
export const __NTSC_UDP_AF_INET6 = 0;

export function __ntsc_udp_os_errno(): number {
  return 0;
}

export function __ntsc_udp_os_write_ipv4(_address: ptr, _ip: number, _port: number): void {
  throw new Error("native:dgram: UDP não implementado nesta plataforma");
}

export function __ntsc_udp_os_write_ipv6(_address: ptr, _bytes: number[], _port: number): void {
  throw new Error("native:dgram: UDP não implementado nesta plataforma");
}

export function __ntsc_udp_os_family(_address: ptr): number {
  return 0;
}

export function __ntsc_udp_os_code(_errno: number): string {
  return "EAFNOSUPPORT";
}

export function __ntsc_udp_os_ecanceled(): number {
  return -1;
}
