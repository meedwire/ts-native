// The state's file for the launcher of Android, by the system's own functions: `native:fs` would bring streams, buffers and dates, more than the launcher itself.
import { foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import type { DeviceState } from "./device.ts";
import { readState, writeState } from "./state-text.ts";

const system = foreign.lib("c");
const opened = system.fn<(path: utf8, how: i32) => i32>("open");
const made = system.fn<(path: utf8, rights: i32) => i32>("creat");
const sizeAt = system.fn<(file: i32, at: isize, from: i32) => isize>("lseek");
const taken = system.fn<(file: i32, into: ptr, bytes: usize) => isize>("read");
const given = system.fn<(file: i32, text: utf8, bytes: usize) => isize>("write");
const measured = system.fn<(text: utf8) => usize>("strlen");
const toDisk = system.fn<(file: i32) => i32>("fsync");
const closed = system.fn<(file: i32) => i32>("close");
const moved = system.fn<(from: utf8, to: utf8) => i32>("rename");
const room = system.fn<(bytes: usize) => ptr>("malloc");
const leave = system.fn<(at: ptr) => void>("free");
// With nothing to add it only gives the address back, and the declared result reads it as text.
const text = system.fn<(at: ptr, more: utf8) => string>("strcat");

const READ = 0, OWN = 0o600, FROM_START = 0, FROM_END = 2;

/** The state of the device; null when there is none, or none that can be read. */
export function readSaved(folder: string): DeviceState | null {
  const file = opened(folder + "/state", READ);
  if (file < 0) return null;
  const size = Math.max(Number(sizeAt(file, 0, FROM_END)), 0), at = room(size + 1);
  sizeAt(file, 0, FROM_START);
  const bytes = Number(taken(file, at, size));
  closed(file);
  mem.writeU8(at, Math.max(bytes, 0), 0);
  const read = text(at, "");
  leave(at);
  try { return readState(read); } catch { return null; }
}

/** The old text or the new one, whatever happens in the middle. Throws when the disk does not take it. */
export function writeSaved(folder: string, state: DeviceState): void {
  const path = folder + "/state", beside = path + ".new", content = writeState(state), bytes = Number(measured(content)), file = made(beside, OWN);
  if (file < 0) throw new Error("the state cannot be written");
  const whole = Number(given(file, content, bytes)) === bytes && toDisk(file) === 0;
  closed(file);
  if (!whole || moved(beside, path) !== 0) throw new Error("the state was not written whole");
  const names = opened(folder, READ);
  if (names >= 0) { toDisk(names); closed(names); }
}
