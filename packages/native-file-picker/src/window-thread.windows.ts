// The threads of Windows: the one of the window that picks files, which holds who calls it until it closes, and the one that reads a file.
// They make no value: it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { CHUNK, JOB_BUFFER, JOB_CELL, JOB_LENGTH, JOB_MOST, JOB_ROOM, JOB_SOURCE, JOB_STATE, OVER, READ, UNREADABLE } from "./read-job.ts";

"use raw";

/** What the window is asked with (OPENFILENAMEW), what became of it (0 while it is open, and written last) and what went wrong (0 when the person gave up). */
export const ASK = 24, ASK_WINDOW = 0, ASK_STATE = 8, ASK_ERROR = 12;
export const PICKED = 1, NOTHING = 2;

const pickOle = foreign.lib("ole32"), pickDialogs = foreign.lib("comdlg32"), pickKernel = foreign.lib("kernel32");
const pickEnter = pickOle.fn<(reserved: ptr, flags: u32) => i32>("CoInitializeEx");
const pickLeave = pickOle.fn<() => void>("CoUninitialize");
const pickOpen = pickDialogs.fn<(what: ptr) => i32>("GetOpenFileNameW");
const pickError = pickDialogs.fn<() => u32>("CommDlgExtendedError");
const pickFile = pickKernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const pickRead = pickKernel.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const pickClose = pickKernel.fn<(handle: ptr) => i32>("CloseHandle");
const pickHeap = pickKernel.fn<() => ptr>("GetProcessHeap");
const pickMemory = pickKernel.fn<(heap: ptr, flags: u32, bytes: usize) => ptr>("HeapAlloc");
const pickLarger = pickKernel.fn<(heap: ptr, flags: u32, at: ptr, bytes: usize) => ptr>("HeapReAlloc");
const pickFree = pickKernel.fn<(heap: ptr, flags: u32, at: ptr) => i32>("HeapFree");

export function native_file_picker_window(ask: usize): usize {
  // The window of the shell wants an apartment of its own.
  const entered = pickEnter(0, 2);
  let state = PICKED;
  if (pickOpen(mem.readUsize(ask, ASK_WINDOW)) === 0) {
    state = NOTHING;
    mem.writeU32(ask, ASK_ERROR, pickError());
  }
  if (entered >= 0) pickLeave();
  mem.writeI32(ask, ASK_STATE, state);
  return 0;
}
abi.c(native_file_picker_window);

function readWhole(job: usize, file: ptr): i32 {
  const heap = pickHeap(), most = mem.readUsize(job, JOB_MOST);
  let room = mem.readUsize(job, JOB_ROOM), length = 0, buffer = pickMemory(heap, 0, room);
  if (buffer === 0) return UNREADABLE;
  let got = 1;
  while (got > 0) {
    if (length === room) {
      room = room * 2;
      const larger = pickLarger(heap, 0, buffer, room);
      if (larger === 0) {
        pickFree(heap, 0, buffer);
        return UNREADABLE;
      }
      buffer = larger;
    }
    const left = room - length;
    mem.writeU32(job, JOB_CELL, 0);
    const isRead = pickRead(file, buffer + length, left < CHUNK ? left : CHUNK, job + JOB_CELL, 0);
    got = mem.readU32(job, JOB_CELL);
    length = length + got;
    if (isRead === 0 || length > most) {
      pickFree(heap, 0, buffer);
      return isRead === 0 ? UNREADABLE : OVER;
    }
  }
  mem.writeUsize(job, JOB_LENGTH, length);
  mem.writeUsize(job, JOB_BUFFER, buffer);
  return READ;
}
export function native_file_picker_read(job: usize): usize {
  // GENERIC_READ, that others read it too, OPEN_EXISTING, from the start to the end.
  const file = pickFile(mem.readUsize(job, JOB_SOURCE), 0x80000000, 1, 0, 3, 0x08000000, 0);
  let state = UNREADABLE;
  // INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
  if (mem.addr(file) < 0xffffffff && mem.addr(file) > 0) {
    state = readWhole(job, file);
    pickClose(file);
  }
  mem.writeI32(job, JOB_STATE, state);
  return 0;
}
abi.c(native_file_picker_read);
