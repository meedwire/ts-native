// A write that the system takes only in part, as with a full disk: the file stays as it was, in `append` and in `replace`. The limit of the size of a
// file, which this process puts on itself, is POSIX (`getrlimit`, `setrlimit`), so this one is not for Windows. The rest of the disk is in `kv_disk.ts`.
import "native:string";
import { console } from "native:console";
import { existsSync, mkdirSync, rmSync } from "native:fs";
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { tmpdir } from "native:os";
import { process } from "native:process";
import { diskAt } from "../../../packages/native-kv/src/disk.ts";
import type { Disk } from "../../../packages/native-kv/src/disk.ts";

const system = foreign.lib("c");
const limits = system.fn<(which: i32, into: ptr) => i32>("getrlimit");
const limit = system.fn<(which: i32, from: ptr) => i32>("setrlimit");
const signal = system.fn<(which: i32, how: usize) => ptr>("signal");
const FILE_SIZE = 1, TOO_BIG = 25, IGNORE = 1;

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("kv_disk_full: " + what);
}
function refused(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : "?"; }
  return "";
}
function bytes(text: string): Uint8Array { return new TextEncoder().encode(text); }
function text(of: Uint8Array | undefined): string { return of === undefined ? "none" : new TextDecoder().decode(of); }

const folder = tmpdir() + "/native-kv-disk-full-" + String(process.pid), path = folder + "/a.kv";
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

const disk: Disk = diskAt(path);
disk.append(bytes("kept"));

// The system takes the first 96 bytes of what comes, and refuses the rest.
const before = new Uint8Array(16), during = new Uint8Array(16);
check(limits(FILE_SIZE, mem.bytes(before)) === 0, "getrlimit");
signal(TOO_BIG, IGNORE);
during.set(before);
mem.writeUsize(mem.bytes(during), 0, 100);
check(limit(FILE_SIZE, mem.bytes(during)) === 0, "setrlimit");
const part = refused((): void => disk.append(new Uint8Array(1000)));
const half = refused((): void => disk.replace(new Uint8Array(1000)));
check(limit(FILE_SIZE, mem.bytes(before)) === 0, "the limit back");
check(part.includes("could not write"), "a part was taken: " + part);
check(half.includes("could not replace"), "half a file was taken: " + half);
check(!existsSync(path + ".new"), "half a copy is left");
disk.append(bytes(" after"));
console.log("full " + text(disk.read()));
disk.close();

const again = diskAt(path);
console.log("reopened " + text(again.read()));
again.close();
rmSync(folder, { recursive: true, force: true });
console.log("NATIVE_KV_DISK_FULL_DONE");
