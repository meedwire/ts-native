// The file of the state, and how a file is written whole. The launcher has only this of the disk: it stays small, and is never replaced.
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from "native:fs";
import { Date } from "native:date";
import { dirname, join } from "native:path";
import type { DeviceState } from "./device.ts";
import { readState, writeState } from "./state-text.ts";

/** On Windows an antivirus may hold a file that was just written: it lets go soon. */
const HELD_MS = 2000;
export function rename(from: string, to: string, windows: boolean): void {
  const start = Date.now();
  for (;;) {
    try { renameSync(from, to); return; } catch (error) { if (!windows || Date.now() - start > HELD_MS) throw error; }
    for (const now = Date.now(); Date.now() - now < 10;);
  }
}

/** The names of a folder are on the disk only after this. Windows does not have it, and does not need it. */
export function keepNames(folder: string, windows: boolean): void {
  if (windows) return;
  const at = openSync(folder, "r");
  try { fsyncSync(at); } finally { closeSync(at); }
}

/** The old text or the new one, whatever happens in the middle. */
export function writeWhole(path: string, text: string, windows: boolean): void {
  const beside = path + ".new", file = openSync(beside, "w");
  try {
    writeSync(file, text);
    fsyncSync(file);
  } finally { closeSync(file); }
  rename(beside, path, windows);
  keepNames(dirname(path), windows);
}

/** The state of the device; null when there is none, or none that can be read. */
export function readSaved(folder: string): DeviceState | null {
  try { return readState(readFileSync(join(folder, "state"), "utf8")); } catch { return null; }
}
export function writeSaved(folder: string, state: DeviceState, windows: boolean): void { writeWhole(join(folder, "state"), writeState(state), windows); }
