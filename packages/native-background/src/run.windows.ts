// A program of Windows itself, run with no window.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { readWide, withMemory, withWide } from "@meedwire/native-win32/text";

const kernel = foreign.lib("kernel32");
const start = kernel.fn<(program: ptr, line: ptr, process: ptr, thread: ptr, inherit: i32, flags: u32, environment: ptr, folder: ptr, startup: ptr, made: ptr) => i32>("CreateProcessW");
const systemFolder = kernel.fn<(out: ptr, units: u32) => u32>("GetSystemDirectoryW");
const moduleName = kernel.fn<(module: ptr, out: ptr, units: u32) => u32>("GetModuleFileNameW");
const waitOne = kernel.fn<(handle: ptr, ms: u32) => u32>("WaitForSingleObject");
const exitCode = kernel.fn<(process: ptr, into: ptr) => i32>("GetExitCodeProcess");
const close = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const lastError = kernel.fn<() => u32>("GetLastError");

const NO_WINDOW = 0x08000000, STARTUP_BYTES = 104, PATH_UNITS = 1024, RUNNING = 259, NOT_YET = 0x102;

/** Where this program is. */
export function programPath(): string {
  return withMemory(PATH_UNITS * 2, (at): string => {
    const units = moduleName(0, at, PATH_UNITS);
    if (units === 0 || units === PATH_UNITS) throw new Error("native-background: Windows does not say where the program is");
    return readWide(at);
  });
}

export interface Started {
  /** Waits up to `ms`. The code of the end, or `undefined` if it has not ended. */
  end(ms: number): number | undefined;
}
/** `name` is a file of the folder of the system, by its whole path: one of the same name beside the app is not it. */
export function runSystem(name: string, words: string): Started {
  const program = withMemory(PATH_UNITS * 2, (at): string => {
    if (systemFolder(at, PATH_UNITS) === 0) throw new Error("native-background: Windows does not say where its programs are (" + lastError() + ")");
    return readWide(at);
  }) + "\\" + name;
  const process = withMemory(STARTUP_BYTES + 24, (from): number => {
    const made = from + STARTUP_BYTES;
    mem.writeU32(from, 0, STARTUP_BYTES);
    if (withWide(program, (path) => withWide("\"" + program + "\" " + words, (line) => start(path, line, 0, 0, 0, NO_WINDOW, 0, 0, from, made))) === 0) {
      throw new Error("native-background: could not run " + name + " (" + lastError() + ")");
    }
    close(mem.readUsize(made + 8));
    return mem.readUsize(made);
  });
  return {
    end: (ms: number): number | undefined => {
      if (waitOne(process, ms) === NOT_YET) return undefined;
      const code = withMemory(8, (at): number => { exitCode(process, at); return mem.readU32(at); });
      close(process);
      return code === RUNNING ? undefined : code;
    },
  };
}
