// The disk of a store, alone, the same on every system: bytes at the end, the cut, the file put in the place of another and the lock of one holder.
// A write that the system takes only in part is in `kv_disk_full.ts`, which asks POSIX for it.
import "native:string";
import { console } from "native:console";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "native:fs";
import { tmpdir } from "native:os";
import { process } from "native:process";
import { diskAt } from "../../../packages/native-kv/src/disk.ts";
import type { Disk } from "../../../packages/native-kv/src/disk.ts";

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("kv_disk: " + what);
}
function refused(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : "?"; }
  return "";
}
function bytes(text: string): Uint8Array { return new TextEncoder().encode(text); }
function text(of: Uint8Array | undefined): string { return of === undefined ? "none" : new TextDecoder().decode(of); }

const folder = tmpdir() + "/native-kv-disk-" + String(process.pid), path = folder + "/a.kv";
rmSync(folder, { recursive: true, force: true });
check(refused((): void => { diskAt(path); }) !== "", "opened in a folder that is not there");
mkdirSync(folder, { recursive: true });

const disk: Disk = diskAt(path);
check(disk.read() === undefined, "a new file");
const whole = bytes("0123456789abcdef");
// A part of an array goes as a part.
disk.append(whole.subarray(2, 8));
disk.append(whole.subarray(0, 0));
disk.append(whole);
disk.cut(9);
disk.cut(100);
disk.append(bytes("+"));
console.log("appended " + text(disk.read()));
check(refused((): void => { diskAt(path); }).includes(path + " is already open"), "a second holder");

writeFileSync(path + ".new", "left by a process that died in the middle of a replace, and longer than what comes");
disk.replace(bytes("new file "));
disk.append(bytes("goes on"));
console.log("replaced " + text(disk.read()));
check(!existsSync(path + ".new"), "the .new is left");
check(refused((): void => { diskAt(path); }) !== "", "a second holder after replace");
check(readFileSync(path, "utf8") === "new file goes on", "the file with the name");

disk.keepBad(bytes("first bad one"));
disk.keepBad(bytes("bad"));
console.log("kept " + readFileSync(path + ".bad", "utf8"));
disk.sync();

const large = new Uint8Array(3000000);
for (let index = 0; index < large.length; index += 4096) large[index] = (index / 4096) % 251;
disk.cut(0);
disk.append(large);
const back = disk.read();
let same = back !== undefined && back.length === large.length;
for (let index = 0; index < large.length && same; index += 512) same = back !== undefined && back[index] === large[index];
check(same, "a large write");
disk.cut(3);
disk.cut(0);
check(disk.read() === undefined, "cut to nothing");
disk.append(bytes("kept"));

disk.close();

const again = diskAt(path);
console.log("reopened " + text(again.read()));
again.close();
rmSync(folder, { recursive: true, force: true });
console.log("NATIVE_KV_DISK_DONE");
