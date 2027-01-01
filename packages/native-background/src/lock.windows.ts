// The locks of a file that nobody else may open: the system lets one go when the process that has it ends, however it ends.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { withWide } from "@meedwire/native-win32/text";

const kernel = foreign.lib("kernel32");
const openFile = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const close = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const wait = kernel.fn<(ms: u32) => void>("Sleep");
const lastError = kernel.fn<() => u32>("GetLastError");

const WRITE = 0x40000000, ALONE = 0, OPEN_ALWAYS = 4, NORMAL = 0x80, NONE = 0xffffffff, TAKEN = 32, AGAIN_MS = 5;

/** The file, or 0 while another process has it. */
function taken(path: string): number {
  return withWide(path, (at): number => {
    // INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
    const file = mem.addr(openFile(at, WRITE, ALONE, 0, OPEN_ALWAYS, NORMAL, 0));
    if (file > 0 && file < NONE) return file;
    const code = lastError();
    if (code !== TAKEN) throw new Error("native-background: could not open " + path + " (" + code + ")");
    return 0;
  });
}

/** Runs `run` with the lock of `path`, waiting for who has it. */
export function between<T>(path: string, run: () => T): T {
  let file = taken(path);
  while (file === 0) {
    wait(AGAIN_MS);
    file = taken(path);
  }
  try { return run(); } finally { close(file); }
}

/** Takes the lock of `path` until the process ends. `false` when another process has it. */
export function hold(path: string): boolean { return taken(path) !== 0; }
