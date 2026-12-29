// Windows: the window of the app, and the shell.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { win32WindowOf } from "@meedwire/native-win32/process-window";
import { withWide } from "@meedwire/native-win32/text";

const user = foreign.lib("user32"), shell = foreign.lib("shell32");
const kernel = foreign.lib("kernel32");
const ownProcess = kernel.fn<() => u32>("GetCurrentProcessId");
const post = user.fn<(window: ptr, message: u32, word: usize, long: usize) => i32>("PostMessageW");
const execute = shell.fn<(window: ptr, verb: ptr, file: ptr, given: ptr, folder: ptr, show: i32) => usize>("ShellExecuteW");

const WM_CLOSE = 0x10;

export function quitApp(): void { post(win32WindowOf(ownProcess()), WM_CLOSE, 0, 0); }
export function openAddress(address: string): void {
  // Above 32 it went well; the rest are errors.
  const status = withWide(address, (file: number): number => execute(0, 0, file, 0, 0, 1));
  if (status <= 32) throw new Error("native-app: could not open " + address + " (" + status + ")");
}
