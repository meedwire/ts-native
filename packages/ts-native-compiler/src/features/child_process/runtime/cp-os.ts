/**
 * native:child_process fallback: the targets without a validated process layer
 * (Android until it is proven on the target, Windows; Linux has cp-os.linux.ts) get the same
 * names, and starting a process throws.
 */
export const __NTSC_CP_STDIO_INHERIT = -1;
export const __NTSC_CP_STDIO_IGNORE = -2;

export interface __NtscCpSyncRun {
  pid: number;
  status: number;
  signal: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

function __ntsc_cp_os_unsupported(): never {
  throw new Error("native:child_process: operação de sistema não implementada nesta plataforma");
}

export function __ntsc_cp_os_socketpair(): number[] {
  return __ntsc_cp_os_unsupported();
}

export function __ntsc_cp_os_close(_fd: number): void {}

export function __ntsc_cp_os_spawn(_file: string, _args: string[], _env: string[], _cwd: string, _stdio: number[], _search: boolean): number {
  return __ntsc_cp_os_unsupported();
}

export function __ntsc_cp_os_wait(_pid: number, _block: boolean): number[] {
  return __ntsc_cp_os_unsupported();
}

export function __ntsc_cp_os_kill(_pid: number, _signal: number): number {
  return __ntsc_cp_os_unsupported();
}

export function __ntsc_cp_os_signal_number(name: string): number {
  if (name === "SIGKILL") return 9;
  if (name === "SIGTERM") return 15;
  if (name === "SIGINT") return 2;
  return -1;
}

export function __ntsc_cp_os_signal_name(signal: number): string {
  if (signal === 9) return "SIGKILL";
  if (signal === 15) return "SIGTERM";
  if (signal === 2) return "SIGINT";
  return "";
}

export function __ntsc_cp_os_errno_code(_errno: number): string {
  return "EIO";
}

export function __ntsc_cp_os_run_sync(_file: string, _args: string[], _env: string[], _cwd: string, _modes: number[], _search: boolean, _input: string, _timeoutMs: number, _killSignal: number): __NtscCpSyncRun {
  return __ntsc_cp_os_unsupported();
}
