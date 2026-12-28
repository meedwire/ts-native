/** The targets without a validated system layer: the calls throw. */
import type { __NtscOsAddress } from "./shapes.ts";

export function __ntsc_os_loadavg(): number[] {
  throw new Error("native:os: operação de sistema não implementada nesta plataforma");
}

export function __ntsc_os_networkInterfaces(): Record<string, __NtscOsAddress[]> {
  throw new Error("native:os: operação de sistema não implementada nesta plataforma");
}
