/**
 * native:process on targets without a platform file (Windows, iOS): the process
 * object exists, but the OS calls are not implemented there yet.
 */
export const __ntsc_process_os_name = "unsupported";

function __ntsc_process_os_unsupported(): never {
  throw new Error("native:process: operação de sistema não implementada nesta plataforma");
}

export function __ntsc_process_os_argv(): string[] {
  return [];
}

export function __ntsc_process_os_environ(): string[] {
  return [];
}

export function __ntsc_process_os_machine(): string {
  return "";
}

export function __ntsc_process_os_exit(_code: number): void {
  __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_write(_fd: number, _text: string): boolean {
  return false;
}

export function __ntsc_process_os_pid(): number {
  return 0;
}

export function __ntsc_process_os_cwd(): string {
  return "";
}

export function __ntsc_process_os_chdir(_path: string): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_errno(): number {
  return 0;
}

export function __ntsc_process_os_watch(_fd: number, _events: number, _previous: number): void {}

export function __ntsc_process_os_watch_child(_pid: number): boolean {
  return false;
}

export function __ntsc_process_os_wait(_fds: number[], _events: number[], _readyFds: number[], _readyEvents: number[], _timeoutMs: number): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_monotonic_ms(): number {
  return 0;
}

export function __ntsc_process_os_getuid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_getgid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_hrtime(): number[] {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_rss(): number {
  return __ntsc_process_os_unsupported();
}

/** The signals this target has: none, and listening to one or sending one is an error. */
export const __ntsc_process_os_signals: readonly string[] = [];

export function __ntsc_process_os_kill(_pid: number, _signal: number): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_signals_open(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_signal_take(_signal: number): number {
  return -1;
}

export function __ntsc_process_os_signal_leave(_signal: number): void {}

export function __ntsc_process_os_signal_next(): number {
  return 0;
}

export function __ntsc_process_os_ppid(): number {
  return __ntsc_process_os_unsupported();
}

export function __ntsc_process_os_usage(): number[] {
  return __ntsc_process_os_unsupported();
}
