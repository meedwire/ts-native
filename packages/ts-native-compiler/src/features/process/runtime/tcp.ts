/**
 * Non-blocking TCP over the POSIX socket API, for the runtimes that implement
 * Node's net/http on the process event loop (`__ntsc_loop_watch`). Woven only
 * when a runtime imports one of these functions. IPv4 and IPv6 (KNOWN_ISSUES
 * §124): an empty host listens on `::` dual-stack (0.0.0.0 when the system has
 * no IPv6), as Node does; `localhost` is 127.0.0.1.
 *
 * Results: a descriptor or count >= 0; -1 would block; -2 failed, with the
 * errno in `__ntsc_tcp_last_error()`. A read also sets `__ntsc_tcp_last_status()`.
 */
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";
import {
  __NTSC_TCP_AF_INET6,
  __NTSC_TCP_AF_UNIX,
  __NTSC_TCP_ENAMETOOLONG,
  __NTSC_TCP_ENOTSOCK,
  __NTSC_TCP_IPPROTO_IPV6,
  __NTSC_TCP_IPPROTO_TCP,
  __NTSC_TCP_KEEPCNT,
  __NTSC_TCP_KEEPIDLE,
  __NTSC_TCP_KEEPINTVL,
  __NTSC_TCP_IPV6_V6ONLY,
  __NTSC_TCP_EAGAIN,
  __NTSC_TCP_EINPROGRESS,
  __NTSC_TCP_NONBLOCK,
  __NTSC_TCP_SEND_FLAGS,
  __NTSC_TCP_SO_ERROR,
  __NTSC_TCP_SO_KEEPALIVE,
  __NTSC_TCP_SO_LINGER,
  __NTSC_TCP_SO_NOSIGPIPE,
  __NTSC_TCP_SO_REUSEADDR,
  __NTSC_TCP_SO_REUSEPORT,
  __NTSC_TCP_SOL_SOCKET,
  __NTSC_TCP_TCP_NODELAY,
  __ntsc_tcp_os_errno,
  __ntsc_tcp_os_family,
  __ntsc_tcp_os_write_ipv4,
  __ntsc_tcp_os_write_ipv6,
  __ntsc_tcp_os_write_unix,
  __ntsc_tcp_os_ai_addrconfig,
  __ntsc_tcp_os_ai_all,
  __ntsc_tcp_os_ai_v4mapped,
  __ntsc_tcp_os_addrinfo_addr_offset,
  __ntsc_tcp_os_addrinfo_next_offset,
  __ntsc_tcp_os_eai_name,
  __ntsc_tcp_os_etimedout,
} from "./tcp-os.ts";

const __ntsc_tcp_libc = foreign.lib("c");
const __ntsc_tcp_socket = __ntsc_tcp_libc.fn<(domain: i32, type: i32, protocol: i32) => i32>("socket");
const __ntsc_tcp_bind = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("bind");
const __ntsc_tcp_listen_os = __ntsc_tcp_libc.fn<(fd: i32, backlog: i32) => i32>("listen");
const __ntsc_tcp_accept_os = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("accept");
const __ntsc_tcp_connect_os = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: i32) => i32>("connect");
const __ntsc_tcp_recv = __ntsc_tcp_libc.fn<(fd: i32, buffer: ptr, size: usize, flags: i32) => isize>("recv");
const __ntsc_tcp_read_os = __ntsc_tcp_libc.fn<(fd: i32, buffer: ptr, size: usize) => isize>("read");
const __ntsc_tcp_isatty = __ntsc_tcp_libc.fn<(fd: i32) => i32>("isatty");
const __ntsc_tcp_lseek = __ntsc_tcp_libc.fn<(fd: i32, offset: isize, whence: i32) => isize>("lseek");
const __ntsc_tcp_send = __ntsc_tcp_libc.fn<(fd: i32, text: utf8, size: usize, flags: i32) => isize>("send");
const __ntsc_tcp_close_os = __ntsc_tcp_libc.fn<(fd: i32) => i32>("close");
const __ntsc_tcp_shutdown_os = __ntsc_tcp_libc.fn<(fd: i32, how: i32) => i32>("shutdown");
const __ntsc_tcp_unlink_os = __ntsc_tcp_libc.fn<(path: utf8) => i32>("unlink");
const __ntsc_tcp_setsockopt = __ntsc_tcp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: i32) => i32>("setsockopt");
const __ntsc_tcp_getsockopt = __ntsc_tcp_libc.fn<(fd: i32, level: i32, name: i32, value: ptr, length: ptr) => i32>("getsockopt");
const __ntsc_tcp_getsockname = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getsockname");
const __ntsc_tcp_getpeername = __ntsc_tcp_libc.fn<(fd: i32, address: ptr, length: ptr) => i32>("getpeername");
const __ntsc_tcp_get_flags = __ntsc_tcp_libc.fn<(fd: i32, command: i32) => i32>("fcntl", { variadicFixedArity: 2 });
const __ntsc_tcp_set_flags = __ntsc_tcp_libc.fn<(fd: i32, command: i32, flags: i32) => i32>("fcntl", { variadicFixedArity: 2 });
const __ntsc_tcp_malloc = __ntsc_tcp_libc.fn<(size: usize) => ptr>("malloc");
const __ntsc_tcp_getaddrinfo = __ntsc_tcp_libc.fn<(node: utf8, service: ptr, hints: ptr, result: ptr) => i32>("getaddrinfo");
const __ntsc_tcp_freeaddrinfo = __ntsc_tcp_libc.fn<(info: ptr) => void>("freeaddrinfo");
const __ntsc_tcp_free = __ntsc_tcp_libc.fn<(address: ptr) => void>("free");

const __NTSC_TCP_AF_INET = 2;
const __NTSC_TCP_SOCK_STREAM = 1;
const __NTSC_TCP_F_GETFL = 3;
const __NTSC_TCP_F_SETFL = 4;

let __ntsc_tcp_status = 0;
let __ntsc_tcp_error = 0;

export const __NTSC_TCP_READ_DATA = 0;
export const __NTSC_TCP_READ_EOF = 1;
export const __NTSC_TCP_READ_AGAIN = 2;
export const __NTSC_TCP_READ_ERROR = 3;

export function __ntsc_tcp_last_status(): number {
  return __ntsc_tcp_status;
}

export function __ntsc_tcp_last_error(): number {
  return __ntsc_tcp_error;
}

/** Dotted IPv4 to its 32-bit value; -1 when `host` is not one. */
export function __ntsc_tcp_parse_ipv4(host: string): number {
  if (host === "" || host === "0.0.0.0") return 0;
  if (host === "localhost") return 0x7f000001;
  return __ntsc_tcp_dotted(host);
}

/** "a.b.c.d" only (no names): its 32-bit value, -1 otherwise. */
function __ntsc_tcp_dotted(host: string): number {
  let value = 0;
  let part = 0;
  let digits = 0;
  let parts = 0;
  let index = 0;
  while (index <= host.byteLength) {
    const code = index < host.byteLength ? host.byteAt(index) : 46;
    if (code === 46) {
      if (digits === 0 || part > 255) return -1;
      value = value * 256 + part;
      parts += 1;
      part = 0;
      digits = 0;
    } else if (code >= 48 && code <= 57) {
      part = part * 10 + (code - 48);
      digits += 1;
    } else {
      return -1;
    }
    index += 1;
  }
  return parts === 4 ? value : -1;
}

function __ntsc_tcp_hex_group(text: string): number {
  if (text.byteLength === 0 || text.byteLength > 4) return -1;
  let value = 0;
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    let digit = -1;
    if (code >= 48 && code <= 57) digit = code - 48;
    else if (code >= 97 && code <= 102) digit = code - 87;
    else if (code >= 65 && code <= 70) digit = code - 55;
    if (digit < 0) return -1;
    value = value * 16 + digit;
    index += 1;
  }
  return value;
}

/** The 16-bit groups of one side of "::" (an IPv4 tail allowed last); null when malformed. */
function __ntsc_tcp_ipv6_groups(text: string, ipv4Tail: boolean): number[] | null {
  const groups: number[] = [];
  if (text.byteLength === 0) return groups;
  const parts = text.split(":");
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    if (ipv4Tail && index === parts.length - 1 && part.byteIndexOf(".") >= 0) {
      const ip = __ntsc_tcp_dotted(part);
      if (ip < 0) return null;
      groups.push(Math.floor(ip / 65536));
      groups.push(ip % 65536);
    } else {
      const value = __ntsc_tcp_hex_group(part);
      if (value < 0) return null;
      groups.push(value);
    }
    index += 1;
  }
  return groups;
}

/** The 16 bytes of an IPv6 literal (`::1`, `fe80::1`, `::ffff:1.2.3.4`); null when `host` is not one. */
export function __ntsc_tcp_parse_ipv6(host: string): number[] | null {
  if (host.byteIndexOf(":") < 0 || host.byteIndexOf("%") >= 0) return null;
  const gap = host.byteIndexOf("::");
  let groups: number[] | null = null;
  if (gap < 0) {
    groups = __ntsc_tcp_ipv6_groups(host, true);
    if (groups === null || groups.length !== 8) return null;
  } else {
    if (host.byteIndexOf("::", gap + 1) >= 0) return null;
    const head = __ntsc_tcp_ipv6_groups(host.byteSlice(0, gap), false);
    const tail = __ntsc_tcp_ipv6_groups(host.byteSlice(gap + 2), true);
    if (head === null || tail === null || head.length + tail.length > 7) return null;
    groups = head;
    let fill = 8 - head.length - tail.length;
    while (fill > 0) {
      groups.push(0);
      fill -= 1;
    }
    let index = 0;
    while (index < tail.length) {
      groups.push(tail[index]!);
      index += 1;
    }
  }
  const bytes: number[] = [];
  let index = 0;
  while (index < 8) {
    bytes.push(Math.floor(groups[index]! / 256));
    bytes.push(groups[index]! % 256);
    index += 1;
  }
  return bytes;
}

function __ntsc_tcp_hex(value: number): string {
  const digits = "0123456789abcdef";
  let out = digits.charAt(value % 16);
  let rest = Math.floor(value / 16);
  while (rest > 0) {
    out = digits.charAt(rest % 16) + out;
    rest = Math.floor(rest / 16);
  }
  return out;
}

/** RFC 5952 text of 16 address bytes, as Node prints it (`::1`, `::ffff:127.0.0.1`). */
function __ntsc_tcp_is_hex_digit(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 102) || (code >= 65 && code <= 70);
}

/** Node's isIPv4: four decimal parts up to 255, without leading zeros. */
export function __ntsc_tcp_is_ipv4_text(input: string): boolean {
  if (input.byteLength === 0) return false;
  let parts = 1;
  let part = 0;
  let digits = 0;
  let index = 0;
  while (index < input.byteLength) {
    const code = input.byteAt(index);
    if (code === 46) {
      if (digits === 0 || part > 255) return false;
      parts += 1;
      part = 0;
      digits = 0;
      if (parts > 4) return false;
    } else {
      if (code < 48 || code > 57) return false;
      // No leading zeros: "01.1.1.1" is not an IPv4 address.
      if (digits === 1 && part === 0) return false;
      part = part * 10 + (code - 48);
      digits += 1;
      if (digits > 3 || part > 255) return false;
    }
    index += 1;
  }
  return parts === 4 && digits > 0 && part <= 255;
}

/** Node's isIPv6 (its regex): the address, then an optional zone (`%eth0`, `%1`). */
export function __ntsc_tcp_is_ipv6_text(input: string): boolean {
  let address = input;
  const zone = input.byteIndexOf("%");
  if (zone >= 0) {
    if (zone === input.byteLength - 1) return false;
    let index = zone + 1;
    while (index < input.byteLength) {
      const code = input.byteAt(index);
      const allowed = __ntsc_tcp_is_hex_digit(code) || (code >= 71 && code <= 90) || (code >= 103 && code <= 122) ||
        code === 45 || code === 46 || code === 58;
      if (!allowed) return false;
      index += 1;
    }
    address = input.byteSlice(0, zone);
  }
  if (__ntsc_tcp_parse_ipv6(address) === null) return false;
  // An IPv4 tail follows isIPv4 (no leading zeros), as Node's regex does.
  if (address.byteIndexOf(".") >= 0) return __ntsc_tcp_is_ipv4_text(address.byteSlice(address.byteLastIndexOf(":") + 1));
  return true;
}

/** Node's isIP of a text: 4, 6 or 0. */
export function __ntsc_tcp_is_ip(input: string): number {
  if (__ntsc_tcp_is_ipv4_text(input)) return 4;
  if (__ntsc_tcp_is_ipv6_text(input)) return 6;
  return 0;
}

export function __ntsc_tcp_format_ipv6(bytes: number[]): string {
  const groups: number[] = [];
  let index = 0;
  while (index < 8) {
    groups.push(bytes[index * 2]! * 256 + bytes[index * 2 + 1]!);
    index += 1;
  }
  if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0xffff) {
    return "::ffff:" + bytes[12] + "." + bytes[13] + "." + bytes[14] + "." + bytes[15];
  }
  // The longest run of two or more zero groups (the first one on a tie) becomes "::".
  let bestStart = -1;
  let bestLength = 0;
  index = 0;
  while (index < 8) {
    if (groups[index] === 0) {
      let end = index;
      while (end < 8 && groups[end] === 0) end += 1;
      if (end - index > bestLength && end - index >= 2) {
        bestStart = index;
        bestLength = end - index;
      }
      index = end;
    } else {
      index += 1;
    }
  }
  let out = "";
  index = 0;
  while (index < 8) {
    if (index === bestStart) {
      out = out + "::";
      index += bestLength;
      continue;
    }
    if (out.byteLength > 0 && out.byteAt(out.byteLength - 1) !== 58) out = out + ":";
    out = out + __ntsc_tcp_hex(groups[index]!);
    index += 1;
  }
  return out;
}

function __ntsc_tcp_fail(): number {
  __ntsc_tcp_error = __ntsc_tcp_os_errno();
  return -2;
}

function __ntsc_tcp_set_option(fd: number, level: number, name: number, value: number): void {
  const cell = __ntsc_tcp_malloc(8);
  mem.writeI32(cell, 0, value);
  __ntsc_tcp_setsockopt(fd, level, name, cell, 4);
  __ntsc_tcp_free(cell);
}

function __ntsc_tcp_configure(fd: number): void {
  const flags = __ntsc_tcp_get_flags(fd, __NTSC_TCP_F_GETFL);
  __ntsc_tcp_set_flags(fd, __NTSC_TCP_F_SETFL, flags | __NTSC_TCP_NONBLOCK);
  if (__NTSC_TCP_SO_NOSIGPIPE !== 0) __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_NOSIGPIPE, 1);
}

const __NTSC_TCP_ANY6: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/** listen() flags: the IPv6 socket without IPv4 (Node's ipv6Only), and SO_REUSEPORT (reusePort). */
export function __ntsc_tcp_listen_ipv6_only(): number { return 1; }
export function __ntsc_tcp_listen_reuse_port(): number { return 2; }

/** Listens on an IPv6 address; -4 when the system has no IPv6 sockets. */
function __ntsc_tcp_listen_ipv6(bytes: number[], port: number, backlog: number, dualStack: boolean, reusePort: boolean): number {
  if (__NTSC_TCP_AF_INET6 === 0) return -4;
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_INET6, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return -4;
  __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_REUSEADDR, 1);
  if (reusePort && __NTSC_TCP_SO_REUSEPORT !== 0) __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_REUSEPORT, 1);
  __ntsc_tcp_set_option(fd, __NTSC_TCP_IPPROTO_IPV6, __NTSC_TCP_IPV6_V6ONLY, dualStack ? 0 : 1);
  const address = __ntsc_tcp_malloc(28);
  __ntsc_tcp_os_write_ipv6(address, bytes, port);
  const bound = __ntsc_tcp_bind(fd, address, 28);
  __ntsc_tcp_free(address);
  if (bound !== 0 || __ntsc_tcp_listen_os(fd, backlog) !== 0) {
    const failed = __ntsc_tcp_fail();
    __ntsc_tcp_close_os(fd);
    return failed;
  }
  __ntsc_tcp_configure(fd);
  return fd;
}

/** A listening socket on host:port (port 0 picks one); -2 on failure. */
export function __ntsc_tcp_listen(host: string, port: number, backlog: number, flags: number = 0): number {
  const any = host === "" || host === "::";
  const ipv6Only = (flags & 1) !== 0;
  const reusePort = (flags & 2) !== 0;
  const v6 = any ? __NTSC_TCP_ANY6 : __ntsc_tcp_parse_ipv6(host);
  if (v6 !== null) {
    const fd6 = __ntsc_tcp_listen_ipv6(v6, port, backlog, any && !ipv6Only, reusePort);
    if (fd6 !== -4) return fd6;
    if (!any) {
      __ntsc_tcp_error = 97;
      return -2;
    }
  }
  const ip = __ntsc_tcp_parse_ipv4(host === "::" ? "" : host);
  if (ip < 0) {
    __ntsc_tcp_error = 0;
    return -2;
  }
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_INET, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return __ntsc_tcp_fail();
  __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_REUSEADDR, 1);
  if (reusePort && __NTSC_TCP_SO_REUSEPORT !== 0) __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_REUSEPORT, 1);
  const address = __ntsc_tcp_malloc(16);
  __ntsc_tcp_os_write_ipv4(address, ip, port);
  const bound = __ntsc_tcp_bind(fd, address, 16);
  __ntsc_tcp_free(address);
  if (bound !== 0 || __ntsc_tcp_listen_os(fd, backlog) !== 0) {
    const failed = __ntsc_tcp_fail();
    __ntsc_tcp_close_os(fd);
    return failed;
  }
  __ntsc_tcp_configure(fd);
  return fd;
}

/** A listening AF_UNIX socket at `path` (the file must not exist); -2 with the error set on failure. */
export function __ntsc_tcp_listen_unix(path: string, backlog: number): number {
  if (__NTSC_TCP_AF_UNIX === 0) {
    __ntsc_tcp_error = 97;
    return -2;
  }
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_UNIX, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return __ntsc_tcp_fail();
  const address = __ntsc_tcp_malloc(112);
  const length = __ntsc_tcp_os_write_unix(address, path);
  if (length < 0) {
    __ntsc_tcp_free(address);
    __ntsc_tcp_close_os(fd);
    __ntsc_tcp_error = __NTSC_TCP_ENAMETOOLONG;
    return -2;
  }
  const bound = __ntsc_tcp_bind(fd, address, length);
  __ntsc_tcp_free(address);
  if (bound !== 0 || __ntsc_tcp_listen_os(fd, backlog) !== 0) {
    const failed = __ntsc_tcp_fail();
    __ntsc_tcp_close_os(fd);
    return failed;
  }
  __ntsc_tcp_configure(fd);
  return fd;
}

/** A non-blocking connect to the AF_UNIX socket at `path`; -2 with the error set on failure. */
export function __ntsc_tcp_connect_unix(path: string): number {
  if (__NTSC_TCP_AF_UNIX === 0) {
    __ntsc_tcp_error = 97;
    return -2;
  }
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_UNIX, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return __ntsc_tcp_fail();
  __ntsc_tcp_configure(fd);
  const address = __ntsc_tcp_malloc(112);
  const length = __ntsc_tcp_os_write_unix(address, path);
  if (length < 0) {
    __ntsc_tcp_free(address);
    __ntsc_tcp_close_os(fd);
    __ntsc_tcp_error = __NTSC_TCP_ENAMETOOLONG;
    return -2;
  }
  const result = __ntsc_tcp_connect_os(fd, address, length);
  __ntsc_tcp_free(address);
  if (result !== 0) {
    const error = __ntsc_tcp_os_errno();
    if (error !== __NTSC_TCP_EINPROGRESS && error !== __NTSC_TCP_EAGAIN) {
      __ntsc_tcp_error = error;
      __ntsc_tcp_close_os(fd);
      return -2;
    }
  }
  return fd;
}

/** Whether `fd` is an AF_UNIX socket (a pipe in Node's words). */
export function __ntsc_tcp_is_unix(fd: number): boolean {
  if (__NTSC_TCP_AF_UNIX === 0) return false;
  const address = __ntsc_tcp_sockaddr(fd, false);
  if (address === 0) return false;
  const unix = __ntsc_tcp_os_family(address) === __NTSC_TCP_AF_UNIX;
  __ntsc_tcp_free(address);
  return unix;
}

/** Removes the file of a pipe (libuv unlinks it when the listening pipe closes). */
export function __ntsc_tcp_unlink(path: string): void {
  __ntsc_tcp_unlink_os(path);
}

const __NTSC_TCP_WANT_TEXT = 1;
const __NTSC_TCP_WANT_FAMILY = 2;

/** Reads the local or peer sockaddr of `fd` into a 128-byte buffer the caller frees; 0 when it failed. */
function __ntsc_tcp_sockaddr(fd: number, peer: boolean): number {
  const address = __ntsc_tcp_malloc(128);
  const length = __ntsc_tcp_malloc(8);
  mem.writeI32(length, 0, 128);
  const ok = peer ? __ntsc_tcp_getpeername(fd, address, length) : __ntsc_tcp_getsockname(fd, address, length);
  __ntsc_tcp_free(length);
  if (ok === 0) return mem.addr(address);
  __ntsc_tcp_free(address);
  return 0;
}

/**
 * libuv's uv_guess_handle: "TTY", "FILE" (a regular file or a device),
 * "PIPE" (a FIFO or an AF_UNIX socket), "TCP", or "UNKNOWN" (not open). A
 * socket answers getsockname; of the rest, a FIFO is the one that cannot seek.
 */
export function __ntsc_tcp_guess_handle(fd: number): string {
  if (__ntsc_tcp_get_flags(fd, __NTSC_TCP_F_GETFL) < 0) return "UNKNOWN";
  if (__ntsc_tcp_isatty(fd) === 1) return "TTY";
  const address = __ntsc_tcp_sockaddr(fd, false);
  if (address !== 0) {
    const family = __ntsc_tcp_os_family(address);
    __ntsc_tcp_free(address);
    return __NTSC_TCP_AF_UNIX !== 0 && family === __NTSC_TCP_AF_UNIX ? "PIPE" : "TCP";
  }
  return __ntsc_tcp_lseek(fd, 0, 1) >= 0 ? "FILE" : "PIPE";
}

function __ntsc_tcp_is_v6(address: number): boolean {
  return __NTSC_TCP_AF_INET6 !== 0 && __ntsc_tcp_os_family(address) === __NTSC_TCP_AF_INET6;
}

/** Port (network order in the sockaddr, same place for IPv4 and IPv6) of the local or peer end. */
function __ntsc_tcp_endpoint_port(fd: number, peer: boolean): number {
  const address = __ntsc_tcp_sockaddr(fd, peer);
  if (address === 0) return -1;
  const port = mem.readU8(address, 2) * 256 + mem.readU8(address, 3);
  __ntsc_tcp_free(address);
  return port;
}

/** The address text or the family ("IPv4"/"IPv6") of the local or peer end. */
function __ntsc_tcp_endpoint(fd: number, peer: boolean, want: number): string {
  const address = __ntsc_tcp_sockaddr(fd, peer);
  if (address === 0) return "";
  const v6 = __ntsc_tcp_is_v6(address);
  const value = want === __NTSC_TCP_WANT_FAMILY ? (v6 ? "IPv6" : "IPv4") : __ntsc_tcp_sockaddr_text(address);
  __ntsc_tcp_free(address);
  return value;
}

/** The address of a sockaddr_in or sockaddr_in6 as text. */
function __ntsc_tcp_sockaddr_text(address: number): string {
  if (__ntsc_tcp_is_v6(address)) {
    const bytes: number[] = [];
    let index = 0;
    while (index < 16) {
      bytes.push(mem.readU8(address, 8 + index));
      index += 1;
    }
    return __ntsc_tcp_format_ipv6(bytes);
  }
  return "" + mem.readU8(address, 4) + "." + mem.readU8(address, 5) + "." + mem.readU8(address, 6) + "." + mem.readU8(address, 7);
}

/**
 * The system resolver (getaddrinfo, SOCK_STREAM, the given family 0/4/6 and
 * hints flags), in its order: the addresses and their families (4/6) go into
 * the lists. 0, or the getaddrinfo status (`__ntsc_tcp_resolve_error_name`).
 * It blocks until the resolver answers.
 */
export function __ntsc_tcp_resolve(host: string, family: number, flags: number, addresses: string[], families: number[]): number {
  const hints = __ntsc_tcp_malloc(64);
  mem.fill(hints, 0, 64);
  mem.writeI32(hints, 0, flags);
  mem.writeI32(hints, 4, family === 4 ? __NTSC_TCP_AF_INET : family === 6 ? __NTSC_TCP_AF_INET6 : 0);
  mem.writeI32(hints, 8, __NTSC_TCP_SOCK_STREAM);
  const result = __ntsc_tcp_malloc(8);
  mem.writeUsize(result, 0, 0);
  const status = __ntsc_tcp_getaddrinfo(host, 0, hints, result);
  __ntsc_tcp_free(hints);
  if (status !== 0) {
    __ntsc_tcp_free(result);
    return status;
  }
  const head = mem.readUsize(result, 0);
  __ntsc_tcp_free(result);
  const addressAt = __ntsc_tcp_os_addrinfo_addr_offset();
  const nextAt = __ntsc_tcp_os_addrinfo_next_offset();
  let info = head;
  while (info !== 0) {
    const kind = mem.readI32(info, 4);
    const address = mem.readUsize(info, addressAt);
    if (address !== 0 && (kind === __NTSC_TCP_AF_INET || kind === __NTSC_TCP_AF_INET6)) {
      addresses.push(__ntsc_tcp_sockaddr_text(address));
      families.push(kind === __NTSC_TCP_AF_INET ? 4 : 6);
    }
    info = mem.readUsize(info, nextAt);
  }
  if (head !== 0) __ntsc_tcp_freeaddrinfo(head);
  return 0;
}

/** libuv's name of a getaddrinfo status (EAI_NONAME, EAI_AGAIN...). */
export function __ntsc_tcp_resolve_error_name(status: number): string {
  return __ntsc_tcp_os_eai_name(status);
}

/** ETIMEDOUT of the system (Node's UV_ETIMEDOUT is its negation). */
export function __ntsc_tcp_etimedout(): number {
  return __ntsc_tcp_os_etimedout();
}

/** The getaddrinfo flags of the system (Node's dns.ADDRCONFIG, V4MAPPED, ALL). */
export function __ntsc_tcp_ai_addrconfig(): number {
  return __ntsc_tcp_os_ai_addrconfig();
}

export function __ntsc_tcp_ai_v4mapped(): number {
  return __ntsc_tcp_os_ai_v4mapped();
}

export function __ntsc_tcp_ai_all(): number {
  return __ntsc_tcp_os_ai_all();
}

export function __ntsc_tcp_local_port(fd: number): number {
  return __ntsc_tcp_endpoint_port(fd, false);
}

export function __ntsc_tcp_local_address(fd: number): string {
  return __ntsc_tcp_endpoint(fd, false, __NTSC_TCP_WANT_TEXT);
}

export function __ntsc_tcp_local_family(fd: number): string {
  return __ntsc_tcp_endpoint(fd, false, __NTSC_TCP_WANT_FAMILY);
}

export function __ntsc_tcp_remote_port(fd: number): number {
  return __ntsc_tcp_endpoint_port(fd, true);
}

export function __ntsc_tcp_remote_address(fd: number): string {
  return __ntsc_tcp_endpoint(fd, true, __NTSC_TCP_WANT_TEXT);
}

export function __ntsc_tcp_remote_family(fd: number): string {
  return __ntsc_tcp_endpoint(fd, true, __NTSC_TCP_WANT_FAMILY);
}

/** A connection from the listening `fd`; -1 when none is waiting. */
export function __ntsc_tcp_accept(fd: number): number {
  const connection = __ntsc_tcp_accept_os(fd, 0, 0);
  if (connection < 0) {
    const error = __ntsc_tcp_os_errno();
    if (error === __NTSC_TCP_EAGAIN) return -1;
    __ntsc_tcp_error = error;
    return -2;
  }
  __ntsc_tcp_configure(connection);
  return connection;
}

/**
 * Starts connecting to host:port: the socket is writable when it is done.
 * With a local address/port the socket is bound first (Node's localAddress);
 * a failed bind returns -3 (the error is the bind's errno).
 */
export function __ntsc_tcp_connect(host: string, port: number, localHost: string = "", localPort: number = 0): number {
  const v6 = __ntsc_tcp_parse_ipv6(host);
  if (v6 !== null) return __ntsc_tcp_connect_ipv6(v6, port, localHost, localPort);
  const ip = __ntsc_tcp_parse_ipv4(host);
  if (ip < 0) {
    __ntsc_tcp_error = 0;
    return -2;
  }
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_INET, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return __ntsc_tcp_fail();
  __ntsc_tcp_configure(fd);
  if (localHost !== "" || localPort > 0) {
    const localIp = localHost === "" ? 0 : __ntsc_tcp_parse_ipv4(localHost);
    if (localIp < 0) {
      __ntsc_tcp_error = 22;
      __ntsc_tcp_close_os(fd);
      return -3;
    }
    const local = __ntsc_tcp_malloc(16);
    __ntsc_tcp_os_write_ipv4(local, localIp, localPort);
    const bound = __ntsc_tcp_bind(fd, local, 16);
    __ntsc_tcp_free(local);
    if (bound !== 0) {
      __ntsc_tcp_error = __ntsc_tcp_os_errno();
      __ntsc_tcp_close_os(fd);
      return -3;
    }
  }
  const address = __ntsc_tcp_malloc(16);
  __ntsc_tcp_os_write_ipv4(address, ip === 0 ? 0x7f000001 : ip, port);
  const result = __ntsc_tcp_connect_os(fd, address, 16);
  __ntsc_tcp_free(address);
  if (result !== 0) {
    const error = __ntsc_tcp_os_errno();
    if (error !== __NTSC_TCP_EINPROGRESS) {
      __ntsc_tcp_error = error;
      __ntsc_tcp_close_os(fd);
      return -2;
    }
  }
  return fd;
}

function __ntsc_tcp_connect_ipv6(bytes: number[], port: number, localHost: string, localPort: number): number {
  if (__NTSC_TCP_AF_INET6 === 0) {
    __ntsc_tcp_error = 97;
    return -2;
  }
  const fd = __ntsc_tcp_socket(__NTSC_TCP_AF_INET6, __NTSC_TCP_SOCK_STREAM, 0);
  if (fd < 0) return __ntsc_tcp_fail();
  __ntsc_tcp_configure(fd);
  if (localHost !== "" || localPort > 0) {
    const local = localHost === "" ? __NTSC_TCP_ANY6 : __ntsc_tcp_parse_ipv6(localHost);
    if (local === null) {
      __ntsc_tcp_error = 22;
      __ntsc_tcp_close_os(fd);
      return -3;
    }
    const localAddress = __ntsc_tcp_malloc(28);
    __ntsc_tcp_os_write_ipv6(localAddress, local, localPort);
    const bound = __ntsc_tcp_bind(fd, localAddress, 28);
    __ntsc_tcp_free(localAddress);
    if (bound !== 0) {
      __ntsc_tcp_error = __ntsc_tcp_os_errno();
      __ntsc_tcp_close_os(fd);
      return -3;
    }
  }
  const address = __ntsc_tcp_malloc(28);
  __ntsc_tcp_os_write_ipv6(address, bytes, port);
  const result = __ntsc_tcp_connect_os(fd, address, 28);
  __ntsc_tcp_free(address);
  if (result !== 0) {
    const error = __ntsc_tcp_os_errno();
    if (error !== __NTSC_TCP_EINPROGRESS) {
      __ntsc_tcp_error = error;
      __ntsc_tcp_close_os(fd);
      return -2;
    }
  }
  return fd;
}

/** The outcome of a connection that became writable: 0 or its errno. */
export function __ntsc_tcp_connect_error(fd: number): number {
  const value = __ntsc_tcp_malloc(8);
  const length = __ntsc_tcp_malloc(8);
  mem.writeI32(value, 0, 0);
  mem.writeI32(length, 0, 4);
  __ntsc_tcp_getsockopt(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_ERROR, value, length);
  const error = mem.readI32(value, 0);
  __ntsc_tcp_free(length);
  __ntsc_tcp_free(value);
  return error;
}

/** Up to `max` bytes as a byte string; the status says data, EOF, would block or error. */
export function __ntsc_tcp_read(fd: number, max: number): string {
  return __ntsc_tcp_read_with(fd, max, false);
}

/** As __ntsc_tcp_read, with read(2): a descriptor that is not a socket (a FIFO, a terminal). */
export function __ntsc_tcp_read_fd(fd: number, max: number): string {
  return __ntsc_tcp_read_with(fd, max, true);
}

function __ntsc_tcp_read_with(fd: number, max: number, plain: boolean): string {
  const buffer = __ntsc_tcp_malloc(max);
  const count = plain ? __ntsc_tcp_read_os(fd, buffer, max) : __ntsc_tcp_recv(fd, buffer, max, 0);
  let text = "";
  if (count > 0) {
    __ntsc_tcp_status = __NTSC_TCP_READ_DATA;
    // The received bytes as a byte string (any byte value, not decoded).
    text = __ntsc_string_from_bytes_native(mem.addr(buffer), count);
  } else if (count === 0) {
    __ntsc_tcp_status = __NTSC_TCP_READ_EOF;
  } else {
    const error = __ntsc_tcp_os_errno();
    if (error === __NTSC_TCP_EAGAIN) {
      __ntsc_tcp_status = __NTSC_TCP_READ_AGAIN;
    } else {
      __ntsc_tcp_status = __NTSC_TCP_READ_ERROR;
      __ntsc_tcp_error = error;
    }
  }
  __ntsc_tcp_free(buffer);
  return text;
}

/** Bytes of `text` written now; -1 would block; -2 failed. */
export function __ntsc_tcp_write(fd: number, text: string): number {
  if (text.byteLength === 0) return 0;
  const written = __ntsc_tcp_send(fd, text, text.byteLength, __NTSC_TCP_SEND_FLAGS);
  if (written >= 0) return written;
  const error = __ntsc_tcp_os_errno();
  if (error === __NTSC_TCP_EAGAIN) return -1;
  __ntsc_tcp_error = error;
  return -2;
}

/** No more writes from this end (FIN); reads continue. */
export function __ntsc_tcp_shutdown_write(fd: number): void {
  __ntsc_tcp_shutdown_os(fd, 1);
}

export function __ntsc_tcp_close(fd: number): void {
  __ntsc_tcp_close_os(fd);
}

/** Closes with SO_LINGER {1, 0}: the peer gets a RST (ECONNRESET), not a FIN. */
export function __ntsc_tcp_reset(fd: number): void {
  if (__NTSC_TCP_SO_LINGER !== 0) {
    const linger = __ntsc_tcp_malloc(8);
    mem.writeI32(linger, 0, 1);
    mem.writeI32(linger, 4, 0);
    __ntsc_tcp_setsockopt(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_LINGER, linger, 8);
    __ntsc_tcp_free(linger);
  }
  __ntsc_tcp_close_os(fd);
}

/** TCP_NODELAY on `fd` (Node's handle.setNoDelay); AF_UNIX descriptors have no such option. */
export function __ntsc_tcp_set_no_delay(fd: number, enable: boolean): void {
  if (__NTSC_TCP_TCP_NODELAY === 0 || __ntsc_tcp_is_unix(fd)) return;
  __ntsc_tcp_set_option(fd, __NTSC_TCP_IPPROTO_TCP, __NTSC_TCP_TCP_NODELAY, enable ? 1 : 0);
}

/** SO_KEEPALIVE on `fd`, with the idle seconds before the first probe (and libuv's probe interval and count) when enabling with a positive delay (Node's handle.setKeepAlive). */
export function __ntsc_tcp_set_keep_alive(fd: number, enable: boolean, delay: number): void {
  if (__NTSC_TCP_SO_KEEPALIVE === 0 || __ntsc_tcp_is_unix(fd)) return;
  __ntsc_tcp_set_option(fd, __NTSC_TCP_SOL_SOCKET, __NTSC_TCP_SO_KEEPALIVE, enable ? 1 : 0);
  if (!enable || delay <= 0) return;
  __ntsc_tcp_set_option(fd, __NTSC_TCP_IPPROTO_TCP, __NTSC_TCP_KEEPIDLE, delay);
  // libuv's defaults next to the idle time, as strace of node shows: probe every second, ten probes.
  if (__NTSC_TCP_KEEPINTVL !== 0) {
    __ntsc_tcp_set_option(fd, __NTSC_TCP_IPPROTO_TCP, __NTSC_TCP_KEEPINTVL, 1);
    __ntsc_tcp_set_option(fd, __NTSC_TCP_IPPROTO_TCP, __NTSC_TCP_KEEPCNT, 10);
  }
}

/** ENOTSOCK of the system (a listen({ fd }) on a pipe). */
export function __ntsc_tcp_enotsock(): number {
  return __NTSC_TCP_ENOTSOCK;
}

/**
 * Node's listen({ fd }): adopts the descriptor as the listening socket. A descriptor that is
 * not a socket or pipe handle (a file, a terminal, a closed or fractional number) is EINVAL, as
 * in Node's createServerHandle; a pipe fails in listen(2) with ENOTSOCK. AF_UNIX sockets are
 * not adopted (EINVAL: the server would have no path to report). -2 with the error set on failure.
 */
export function __ntsc_tcp_listen_fd(fd: number, backlog: number): number {
  const kind = fd === Math.floor(fd) && fd <= 2147483647 ? __ntsc_tcp_guess_handle(fd) : "UNKNOWN";
  if ((kind !== "TCP" && kind !== "PIPE") || __ntsc_tcp_is_unix(fd)) {
    __ntsc_tcp_error = 22;
    return -2;
  }
  if (__ntsc_tcp_listen_os(fd, backlog) !== 0) return __ntsc_tcp_fail();
  __ntsc_tcp_configure(fd);
  return fd;
}
