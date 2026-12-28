/** native:os fallback: the targets without a validated system layer; the calls throw. */
import type { __NtscOsCpu } from "./shapes.ts";

export const __ntsc_os_os_platform = "unknown";
export const __ntsc_os_os_type = "Unknown";

function __ntsc_os_os_unsupported(): never {
  throw new Error("native:os: operação de sistema não implementada nesta plataforma");
}

export function __ntsc_os_os_uname(_field: number): string {
  return __ntsc_os_os_unsupported();
}

export function __ntsc_os_os_hostname(): string {
  return __ntsc_os_os_unsupported();
}

export function __ntsc_os_os_uptime(): number {
  return __ntsc_os_os_unsupported();
}

export function __ntsc_os_os_totalmem(): number {
  return __ntsc_os_os_unsupported();
}

export function __ntsc_os_os_freemem(): number {
  return __ntsc_os_os_unsupported();
}

export function __ntsc_os_os_cpus(): __NtscOsCpu[] {
  return __ntsc_os_os_unsupported();
}
