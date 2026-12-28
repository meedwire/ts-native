// Windows: the open window of comdlg32, in a thread of its own, so that the one of the app goes on.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { readWide, wideLength, withMemory, withWide, writeWide } from "@meedwire/native-win32/text";
import { broughtIn, pause } from "./bring.ts";
import { filterTexts, nameOf, OFN, pathsOf } from "./ofn.ts";
import { FilePickerError, windowsPatterns, type ChosenFile, type Filter } from "./pick.ts";
import { JOB, JOB_BUFFER, JOB_LENGTH, JOB_MOST, JOB_ROOM, JOB_SOURCE, JOB_STATE, LEAST_ROOM, OVER, READ } from "./read-job.ts";
import { ASK, ASK_ERROR, ASK_STATE, ASK_WINDOW, native_file_picker_read, native_file_picker_window, PICKED } from "./window-thread.windows.ts";

const kernel = foreign.lib("kernel32");
const activeWindow = foreign.lib("user32").fn<() => ptr>("GetActiveWindow");
const attributesOf = kernel.fn<(path: ptr, level: i32, into: ptr) => i32>("GetFileAttributesExW");
const valueOf = foreign.lib("advapi32").fn<(root: usize, key: ptr, name: ptr, flags: u32, kind: ptr, data: ptr, bytes: ptr) => i32>("RegGetValueW");
const processHeap = kernel.fn<() => ptr>("GetProcessHeap");
const heapAlloc = kernel.fn<(heap: ptr, flags: u32, bytes: usize) => ptr>("HeapAlloc"), heapFree = kernel.fn<(heap: ptr, flags: u32, at: ptr) => i32>("HeapFree");
const threadStart = kernel.fn<(security: ptr, stack: usize, run: ptr, argument: ptr, flags: u32, id: ptr) => ptr>("CreateThread");
const threadEnd = kernel.fn<(thread: ptr, ms: u32) => u32>("WaitForSingleObject"), closeHandle = kernel.fn<(handle: ptr) => i32>("CloseHandle");

// Thousands of names, in units of UTF-16.
const FILE_ROOM = 1 << 18, ZEROED = 8, FOREVER = 0xffffffff, CLASSES_ROOT = 0x80000000, ONLY_TEXT = 2, TYPE_BYTES = 512;

/** Memory of the system until `run` ends, also across turns. */
async function holding<T>(bytes: number, run: (at: number) => Promise<T>): Promise<T> {
  const at = mem.addr(heapAlloc(processHeap(), ZEROED, bytes));
  if (at === 0) throw new FilePickerError("unavailable");
  try { return await run(at); } finally { heapFree(processHeap(), 0, at); }
}
/** False when there is no thread; true when the word at `state` is not 0 any more. */
async function inThread(run: ptr, given: number, state: number): Promise<boolean> {
  const thread = threadStart(0, 0, run, given, 0, 0);
  if (mem.addr(thread) === 0) return false;
  while (mem.readI32(given, state) === 0) await pause(8);
  threadEnd(thread, FOREVER);
  closeHandle(thread);
  return true;
}

export function openPicker(filter: Filter, many: boolean): Promise<ChosenFile[] | null> {
  const texts = filterTexts(windowsPatterns(filter)), units = texts.map(wideLength), owner = activeWindow();
  const filterBytes = (units.reduce((all, one) => all + one, 0) + 1) * 2, windowAt = ASK, filterAt = windowAt + OFN.bytes, fileAtByte = filterAt + filterBytes;
  return holding(fileAtByte + FILE_ROOM * 2, async (ask) => {
    const window = ask + windowAt, answer = ask + fileAtByte;
    let at = ask + filterAt;
    texts.forEach((text, i) => {
      const length = units[i] ?? 0;
      writeWide(text, at, length);
      at += length * 2;
    });
    mem.writeU32(window, OFN.size, OFN.bytes);
    mem.writePtr(window, OFN.owner, owner);
    mem.writeUsize(window, OFN.filter, ask + filterAt);
    mem.writeU32(window, OFN.filterIndex, 1);
    mem.writeUsize(window, OFN.file, answer);
    mem.writeU32(window, OFN.fileRoom, FILE_ROOM);
    mem.writeU32(window, OFN.flags, many ? OFN.always | OFN.many : OFN.always);
    mem.writeUsize(ask, ASK_WINDOW, window);
    if (!await inThread(foreign.addressOf(native_file_picker_window), ask, ASK_STATE)) throw new FilePickerError("unavailable");
    if (mem.readI32(ask, ASK_STATE) === PICKED) return pathsOf(textsAt(answer)).map(fileAt);
    if (mem.readU32(ask, ASK_ERROR) !== 0) throw new FilePickerError("unavailable");
    return null;
  });
}
/** The texts one after the other, up to an empty one. */
function textsAt(from: number): string[] {
  const texts: string[] = [];
  for (let at = from; mem.readU16(at, 0) !== 0; at += 2) {
    texts.push(readWide(at));
    while (mem.readU16(at, 0) !== 0) at += 2;
  }
  return texts;
}
export function fileAt(path: string): ChosenFile {
  const name = nameOf(path), size = sizeOf(path);
  return { name, type: typeOf(name), size, read: (most: number): Promise<Uint8Array | null> => readFile(path, size, most) };
}
// WIN32_FILE_ATTRIBUTE_DATA: the size is in its last two words, the high one first.
function sizeOf(path: string): number | null {
  return withWide(path, (wide) => withMemory(36, (into) => attributesOf(wide, 0, into) === 0 ? null : mem.readU32(into, 28) * 0x100000000 + mem.readU32(into, 32)));
}
/** What the registry says of the extension. */
function typeOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return withWide(name.slice(dot), (key) => withWide("Content Type", (value) => withMemory(TYPE_BYTES + 8, (at) => {
    mem.writeU32(at, 0, TYPE_BYTES);
    return valueOf(CLASSES_ROOT, key, value, ONLY_TEXT, 0, at + 8, at) === 0 ? readWide(at + 8) : null;
  })));
}
function readFile(path: string, size: number | null, most: number): Promise<Uint8Array | null> {
  const units = wideLength(path);
  return holding(JOB + units * 2, async (job) => {
    writeWide(path, job + JOB, units);
    mem.writeUsize(job, JOB_SOURCE, job + JOB);
    mem.writeUsize(job, JOB_MOST, most);
    mem.writeUsize(job, JOB_ROOM, Math.max(LEAST_ROOM, (size ?? 0) + 1));
    if (!await inThread(foreign.addressOf(native_file_picker_read), job, JOB_STATE)) throw new FilePickerError("unreadable");
    const state = mem.readI32(job, JOB_STATE), buffer = mem.readUsize(job, JOB_BUFFER);
    if (state === OVER) return null;
    if (state !== READ) throw new FilePickerError("unreadable");
    try { return await broughtIn(buffer, mem.readUsize(job, JOB_LENGTH)); } finally { heapFree(processHeap(), 0, buffer); }
  });
}
