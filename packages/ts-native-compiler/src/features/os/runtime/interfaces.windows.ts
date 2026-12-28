import type { __NtscOsAddress } from "./shapes.ts";

/** Windows has no load average: zeros, as in Node. */
export function __ntsc_os_loadavg(): number[] {
  return [0, 0, 0];
}

export function __ntsc_os_networkInterfaces(): Record<string, __NtscOsAddress[]> {
  throw new Error("native:os: networkInterfaces não implementado no Windows");
}
