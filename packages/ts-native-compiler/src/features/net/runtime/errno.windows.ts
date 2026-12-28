/** The name of a system error on Windows, where they come by the numbers of libuv (process/runtime/tcp-os.windows.ts); 97 and 22 are the ones tcp.ts itself gives. */
export function __ntsc_net_errno_code(errno: number): string {
  if (errno === 4078) return "ECONNREFUSED";
  if (errno === 4039) return "ETIMEDOUT";
  if (errno === 4077) return "ECONNRESET";
  if (errno === 4073) return "EHOSTUNREACH";
  if (errno === 4062) return "ENETUNREACH";
  if (errno === 4063) return "ENETDOWN";
  if (errno === 4047) return "EPIPE";
  if (errno === 4053) return "ENOTCONN";
  if (errno === 4091) return "EADDRINUSE";
  if (errno === 4090) return "EADDRNOTAVAIL";
  if (errno === 4092) return "EACCES";
  if (errno === 4071 || errno === 22) return "EINVAL";
  if (errno === 4050) return "ENOTSOCK";
  if (errno === 4089 || errno === 97) return "EAFNOSUPPORT";
  if (errno === 4066) return "EMFILE";
  if (errno === 4060) return "ENOBUFS";
  return "EIO";
}
