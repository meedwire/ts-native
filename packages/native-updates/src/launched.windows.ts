import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { JSON } from "native:json";
import { mem } from "native:mem";
import process from "native:process";
import "native:string";
import { win32FileText } from "@meedwire/native-win32/files";
import { withMemory, withWide } from "@meedwire/native-win32/text";
import type { Launched, Shipped } from "./launch.ts";
import { AGAIN } from "./launcher-again.ts";

const kernel = foreign.lib("kernel32");
const inheritance = kernel.fn<(handle: ptr, mask: u32, value: u32) => i32>("SetHandleInformation");
const setEvent = kernel.fn<(event: ptr) => i32>("SetEvent");
const closeHandle = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const startup = kernel.fn<(into: ptr) => void>("GetStartupInfoW");
const start = kernel.fn<(program: ptr, line: ptr, process: ptr, thread: ptr, inherit: i32, flags: u32, environment: ptr, folder: ptr, startup: ptr, made: ptr) => i32>("CreateProcessW");
const STARTUP_BYTES = 104, INHERIT = 1;

export function launched(): Launched | null {
  const { NATIVE_UPDATES: handles, NATIVE_UPDATES_FOLDER: folder, NATIVE_UPDATES_INSTALLED: installed, NATIVE_UPDATES_LAUNCHER: launcher } = process.env;
  if (handles === undefined || folder === undefined || installed === undefined || launcher === undefined) return null;
  const [lock, event] = handles.split(",").map(Number), about = win32FileText(installed + "\\version.json");
  if (lock === undefined || event === undefined || about === "") return null;
  // A program that this one starts must not keep the app as open after it closes.
  inheritance(lock, INHERIT, 0);
  inheritance(event, INHERIT, 0);
  return {
    folder, installed, shipped: JSON.parse<Shipped>(about), host: "",
    well: (): void => { setEvent(event); },
    again: (): boolean => withMemory(STARTUP_BYTES + 24, (from) => {
      const made = from + STARTUP_BYTES;
      startup(from);
      const line = "\"" + launcher + "\" " + AGAIN;
      if (withWide(launcher, (path) => withWide(line, (words) => start(path, words, 0, 0, 0, 0, 0, 0, from, made))) === 0) return false;
      closeHandle(mem.readUsize(made));
      closeHandle(mem.readUsize(made + 8));
      return true;
    }),
  };
}
