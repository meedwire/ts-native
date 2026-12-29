// The folder of the updates in the disk of the device:
//
//   state          what the device remembers, one text, always whole
//   device         its number, drawn once
//   <release>-<n>  each version, with the list of what it is made of in `files.json`
//   *.part         one that is still coming
//
// Anything that takes time runs in another thread: the app is on the screen meanwhile.
import { createHash, randomBytes } from "native:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, writeSync } from "native:fs";
import { Date } from "native:date";
import { JSON } from "native:json";
import { dirname, join } from "native:path";
import process from "native:process";
import "native:string";
import { background } from "native:threads";
import type { Disk } from "./client.ts";
import { applyDelta } from "./delta.ts";
import { type DeviceState, firstState, type Installed } from "./device.ts";
import type { VersionFile } from "./orders.ts";
import { versionPath } from "./packed.ts";
import { listPacked, openSource, readFully, type Source } from "./packed-file.ts";
import { keepNames, readSaved, rename, writeSaved, writeWhole } from "./state-file.ts";

export const LIST = "files.json";
const CHUNK = 262144;
/** Which system it is, asked in the thread of the app: the others are told. */
const onWindows = (): boolean => process.platform === "win32";

/** The state of the device, or the first one when there is none that can be read. */
export function savedState(folder: string, embedded: Installed, now: number): DeviceState {
  mkdirSync(folder, { recursive: true });
  const saved = readSaved(folder);
  if (saved !== null) return saved;
  const number = join(folder, "device");
  let device = "";
  try { device = readFileSync(number, "utf8").trim(); } catch { /* the first time */ }
  if (device === "") {
    device = randomBytes(16).toString("hex");
    writeWhole(number, device, onWindows());
  }
  return firstState(device, embedded, now);
}
export function saveState(folder: string, state: DeviceState): void { writeSaved(folder, state, onWindows()); }

export function listOf(folder: string): VersionFile[] {
  try { return JSON.parse<VersionFile[]>(readFileSync(join(folder, LIST), "utf8")); } catch { return []; }
}

// ---- in another thread -------------------------------------------------------------

/** SHA-256 of a file, or an empty text when there is none. */
export function hashFile(path: string): string {
  if (!existsSync(path)) return "";
  const source = openSource(path);
  try { return hashSource(source); } finally { closeSync(source.file); }
}

function eachChunk({ file, start, size }: Source, take: (bytes: Uint8Array) => void): void {
  const chunk = new Uint8Array(CHUNK);
  for (let at = 0; at < size;) {
    const count = readSync(file, chunk, 0, Math.min(CHUNK, size - at), start + at);
    if (count === 0) throw new Error("the file is shorter than it should be");
    take(chunk.subarray(0, count));
    at += count;
  }
}
function hashSource(source: Source): string {
  const hash = createHash("sha256");
  eachChunk(source, (bytes) => { hash.update(bytes); });
  return hash.digest("hex");
}

/** The files of the version that is inside the app file: nobody wrote their list. */
export function listInstalled(folder: string): VersionFile[] {
  const files: VersionFile[] = [];
  for (const { path, stored } of listPacked(folder)) {
    const name = versionPath(path);
    if (name === "" || !stored) continue;
    const source = openSource(folder + "/" + name);
    try { files.push({ path: name, sha256: hashSource(source), size: source.size }); } finally { closeSync(source.file); }
  }
  return files;
}

function writeAll(file: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.length;) at += writeSync(file, bytes, at, bytes.length - at);
}

function making(to: string, make: (file: number) => void): void {
  mkdirSync(dirname(to), { recursive: true });
  const file = openSync(to, "w");
  try {
    make(file);
    fsyncSync(file);
  } finally { closeSync(file); }
}

export function copyFile(from: string, to: string): void {
  const source = openSource(from);
  try { making(to, (file) => { eachChunk(source, (bytes) => { writeAll(file, bytes); }); }); } finally { closeSync(source.file); }
}

export function patchFile(from: string, difference: string, to: string, size: number): void {
  const old = openSource(from);
  try {
    making(to, (file) => {
      applyDelta(readFileSync(difference), {
        size: old.size,
        read: (at: number, into: Uint8Array): void => { readFully(old.file, into, old.start + at); },
      }, size, (bytes: Uint8Array): void => { writeAll(file, bytes); });
    });
  } finally { closeSync(old.file); }
}

function finish(folder: string, files: readonly VersionFile[], windows: boolean): void {
  // Android does not open a program that can still be written.
  if (!windows) for (const file of files) chmodSync(join(folder, file.path), file.executable === true ? 0o555 : 0o444);
  writeWhole(join(folder, LIST), JSON.stringify(files), windows);
  // The names of what is in the folders of the version: the folder itself was kept above.
  const kept: string[] = [folder];
  for (const file of files) {
    for (let inside = dirname(join(folder, file.path)); !kept.includes(inside); inside = dirname(inside)) {
      keepNames(inside, windows);
      kept.push(inside);
    }
  }
}

function named(from: string, to: string, windows: boolean): void {
  rename(from, to, windows);
  keepNames(dirname(to), windows);
}

// ---- the disk of the client --------------------------------------------------------

/** `folder` is the one of the updates; `embedded`, the one of the version that came with the installer. */
export function folderDisk(folder: string, embedded: string): Disk {
  const windows = onWindows();
  const place = (version: Installed): string => version.folder === "" ? embedded : join(folder, version.folder);
  return {
    save: (state: DeviceState): void => { saveState(folder, state); },
    sha256: async (path: string): Promise<string | null> => {
      const full = join(folder, path), found = await background(() => hashFile(full));
      return found === "" ? null : found;
    },
    copy: (from: string, to: string): Promise<void> => {
      const full = join(folder, to);
      return background(() => { copyFile(from, full); });
    },
    patch: (from: string, difference: string, to: string, size: number): Promise<void> => {
      const change = join(folder, difference), full = join(folder, to);
      return background(() => { patchFile(from, change, full, size); });
    },
    remove: (path: string): Promise<void> => {
      const full = join(folder, path);
      return background(() => { rmSync(full, { recursive: true, force: true }); });
    },
    publish: (from: string, to: string): Promise<void> => {
      const before = join(folder, from), after = join(folder, to);
      return background(() => { named(before, after, windows); });
    },
    folders: (): string[] => readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    pathOf: (version: Installed, file: string): string => join(place(version), file),
    filesOf: async (version: Installed): Promise<readonly VersionFile[]> => {
      const from = place(version);
      return from.endsWith("!") ? await background(() => listInstalled(from)) : listOf(from);
    },
    writeFiles: (part: string, files: readonly VersionFile[]): Promise<void> => {
      const full = join(folder, part);
      return background(() => { finish(full, files, windows); });
    },
  };
}
