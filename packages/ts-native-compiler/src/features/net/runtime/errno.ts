import { __ntsc_tcp_enotsock } from "native:process";

/** The name of a system error: Darwin / Linux values; the TCP layer reports the platform's own errno. */
export function __ntsc_net_errno_code(errno: number): string {
  if (errno === 48 || errno === 98) return "EADDRINUSE";
  if (errno === 61 || errno === 111) return "ECONNREFUSED";
  if (errno === 54 || errno === 104) return "ECONNRESET";
  if (errno === 32) return "EPIPE";
  if (errno === 2) return "ENOENT";
  if (errno === 20) return "ENOTDIR";
  if (errno === 22) return "EINVAL";
  if (errno === __ntsc_tcp_enotsock()) return "ENOTSOCK";
  if (errno === 63 || errno === 36) return "ENAMETOOLONG";
  if (errno === 13) return "EACCES";
  if (errno === 49 || errno === 99) return "EADDRNOTAVAIL";
  if (errno === 60 || errno === 110) return "ETIMEDOUT";
  return "EIO";
}
