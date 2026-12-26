// Windows: the clipboard of user32.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readWide, wideLength, withWide, writeWide } from "@meedwire/native-win32/text";

const user = foreign.lib("user32"), kernel = foreign.lib("kernel32");
const activeWindow = user.fn<() => ptr>("GetActiveWindow");
const boardOpen = user.fn<(window: ptr) => i32>("OpenClipboard");
const boardClose = user.fn<() => i32>("CloseClipboard");
const boardEmpty = user.fn<() => i32>("EmptyClipboard");
const boardGet = user.fn<(format: u32) => ptr>("GetClipboardData");
const boardPut = user.fn<(format: u32, data: ptr) => ptr>("SetClipboardData");
const boardFormat = user.fn<(name: ptr) => u32>("RegisterClipboardFormatW");
const globalAlloc = kernel.fn<(flags: u32, bytes: usize) => ptr>("GlobalAlloc");
const globalFree = kernel.fn<(data: ptr) => ptr>("GlobalFree");
const globalLock = kernel.fn<(data: ptr) => ptr>("GlobalLock");
const globalUnlock = kernel.fn<(data: ptr) => i32>("GlobalUnlock");

const UNICODE = 13, MOVABLE = 2;

// The clipboard keeps the memory it is given.
function put(format: number, bytes: number, fill: (at: number) => void): boolean {
  const data = mem.addr(globalAlloc(MOVABLE, bytes));
  if (data === 0) return false;
  fill(mem.addr(globalLock(data)));
  globalUnlock(data);
  if (mem.addr(boardPut(format, data)) !== 0) return true;
  globalFree(data);
  return false;
}

export function writeClipboard(text: string, options: { secret?: boolean } = {}): boolean {
  if (boardOpen(activeWindow()) === 0) return false;
  try {
    boardEmpty();
    if (options.secret === true) {
      // A zero for the first two is a no; the third one is a no by being there.
      for (const name of ["CanIncludeInClipboardHistory", "CanUploadToCloudClipboard", "ExcludeClipboardContentFromMonitorProcessing"]) {
        if (!put(withWide(name, (at: number): number => boardFormat(at)), 4, (at: number): void => { mem.writeU32(at, 0, 0); })) return false;
      }
    }
    const units = wideLength(text);
    return put(UNICODE, units * 2, (at: number): void => { writeWide(text, at, units); });
  } finally { boardClose(); }
}
export function readClipboard(): string {
  if (boardOpen(activeWindow()) === 0) return "";
  try {
    const data = mem.addr(boardGet(UNICODE)), wide = data === 0 ? 0 : mem.addr(globalLock(data));
    if (wide === 0) return "";
    try { return readWide(wide); } finally { globalUnlock(data); }
  } finally { boardClose(); }
}
