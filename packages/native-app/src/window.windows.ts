// The few calls of user32 that make a control of Windows for the page (`ts-native-ui/native`).
import "native:string";
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { controlsHome, forgetControl } from "@meedwire/native-win32/controls";

export { onControl } from "@meedwire/native-win32/controls";

const user = foreign.lib("user32"), kernel = foreign.lib("kernel32");
const create = user.fn<(extra: u32, kind: ptr, title: ptr, style: u32, x: i32, y: i32, width: i32, height: i32, parent: isize, menu: ptr, program: ptr, own: ptr) => ptr>("CreateWindowExW");
export const sendMessage = user.fn<(window: ptr, message: u32, wide: usize, long: usize) => usize>("SendMessageW");
export const enableWindow = user.fn<(window: ptr, on: i32) => i32>("EnableWindow");
const destroy = user.fn<(window: ptr) => i32>("DestroyWindow");
const allocate = kernel.fn<(flags: u32, bytes: usize) => ptr>("GlobalAlloc"), free = kernel.fn<(data: ptr) => ptr>("GlobalFree");
const toWide = kernel.fn<(page: u32, flags: u32, text: utf8, bytes: i32, out: ptr, room: i32) => i32>("MultiByteToWideChar");
const lastError = kernel.fn<() => u32>("GetLastError");
const CHILD = 0x40000000, ROOM = 256;

export function destroyWindow(window: number): void { forgetControl(window); destroy(window); }
/** A control by the name of its class. Nobody sees it until the page shows it. */
export function childWindow(kind: string, style = 0): number {
  const name = mem.addr(allocate(0x40, ROOM * 2));
  toWide(65001, 0, kind, -1, name, ROOM);
  const made = mem.addr(create(0, name, 0, CHILD + style, 0, 0, 0, 0, controlsHome(), 0, 0, 0)), code = made === 0 ? lastError() : 0;
  free(name);
  if (made === 0) throw new Error(`native-app: no control ${kind} (${code})`);
  return made;
}
