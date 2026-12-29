// A file that may be inside another: `/…/base.apk!/lib/arm64-v8a/libversion.so`, as the system itself writes it.
import { closeSync, fstatSync, openSync, readSync } from "native:fs";
import "native:string";
import { type Packed, packedIn, type ReadAt, startOf, versionPath } from "./packed.ts";

/** The descriptor, and the part of it that is the file. */
export interface Source { readonly file: number; readonly start: number; readonly size: number }

export function readFully(file: number, into: Uint8Array, at: number): void {
  for (let done = 0; done < into.length;) {
    const count = readSync(file, into, done, into.length - done, at + done);
    if (count === 0) throw new Error("the file is shorter than it should be");
    done += count;
  }
}
const reader = (file: number): ReadAt => (at, length) => {
  const bytes = new Uint8Array(length);
  readFully(file, bytes, at);
  return bytes;
};

/** What is in an app file. `folder` is `…/base.apk!`. */
export function listPacked(folder: string): Packed[] {
  const file = openSync(folder.slice(0, -1), "r");
  try { return packedIn(fstatSync(file).size, reader(file)); } finally { closeSync(file); }
}

/** Who opened it closes `file`. */
export function openSource(path: string): Source {
  const cut = path.indexOf("!/"), file = openSync(cut < 0 ? path : path.slice(0, cut), "r");
  try {
    const { size } = fstatSync(file);
    if (cut < 0) return { file, start: 0, size };
    const read = reader(file), name = path.slice(cut + 2), one = packedIn(size, read).find((inside) => versionPath(inside.path) === name);
    if (one === undefined || !one.stored) throw new Error("the installed app does not have " + name + " as it is");
    return { file, start: startOf(one, read), size: one.size };
  } catch (error) {
    closeSync(file);
    throw error;
  }
}
