// native:fs as a device uses it (an app that keeps files): replaces a file by another, reads and writes at a place without
// moving the one of the file, names that are not ASCII, paths longer than 260, a file that others have open, and reads in
// many threads at once. The same output on macOS, Linux, Android and Windows. The folder comes in FS_FOLDER; without it, /tmp.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { createHash } from "native:crypto";
import { Date } from "native:date";
import { appendFileSync, chmodSync, closeSync, existsSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, writeSync } from "native:fs";
import process from "native:process";
import "native:string";
import { parallel } from "native:threads";

const root = (process.env.FS_FOLDER ?? "/tmp") + "/ntsc-fs-devices-" + process.pid;
rmSync(root, { recursive: true, force: true });
mkdirSync(root + "/a/b", { recursive: true });

function failure(label: string, run: () => void): void {
  try {
    run();
    console.log(label, "no error");
  } catch (error) {
    if (error instanceof Error) {
      const known = error as Error & { code?: string; syscall?: string };
      console.log(label, known.code, known.syscall);
    }
  }
}

// One file takes the place of another, also while somebody reads the old one.
const state = root + "/state";
writeFileSync(state, "old");
const reader = openSync(state, "r");
writeFileSync(state + ".new", "newer");
renameSync(state + ".new", state);
const seen = new Uint8Array(8);
console.log("replaced", readFileSync(state, "utf8"), readdirSync(root).sort().join(","), "who had it reads", readSync(reader, seen, 0, 8, 0));
closeSync(reader);

// A place given to the call does not move the one of the file.
const file = openSync(root + "/places", "w+");
writeSync(file, "0123456789");
writeSync(file, "AB", 2);
writeSync(file, "x");
const part = new Uint8Array(3);
readSync(file, part, 0, 3, 1);
const at = readSync(file, new Uint8Array(4), 0, 4, null);
console.log("places", readFileSync(root + "/places", "utf8"), Buffer.from(part).toString("utf8"), at);
ftruncateSync(file, 4);
fsyncSync(file);
console.log("cut", fstatSync(file).size, fstatSync(file).isFile(), readSync(file, part, 0, 3, 4));
closeSync(file);
appendFileSync(root + "/places", "+end");
const both = openSync(root + "/places", "r+");
writeSync(both, "Z", 0);
closeSync(both);
console.log("appended", readFileSync(root + "/places", "utf8"));

// Names and lengths.
writeFileSync(root + "/a/ação 日本 😀.txt", "é");
console.log("names", readdirSync(root + "/a").sort().join("|"), statSync(root + "/a/ação 日本 😀.txt").size);
let long = root + "/long";
for (let level = 0; level < 8; level++) long = long + "/" + "folder-with-a-long-name-" + level + "-0123456789012345678901234567890123456789";
mkdirSync(long, { recursive: true });
writeFileSync(long + "/file", "deep");
renameSync(long + "/file", long + "/again");
console.log("long", long.length - root.length > 260, readFileSync(long + "/again", "utf8"), readdirSync(long).join(","), lstatSync(long).isDirectory());

// Errors have the names of Node.
failure("no file", () => { readFileSync(root + "/none"); });
failure("no folder", () => { writeFileSync(root + "/none/file", ""); });
failure("there already", () => { openSync(state, "wx"); });
failure("folder there", () => { mkdirSync(root + "/a"); });
failure("not empty", () => { rmSync(root + "/a"); });
failure("write in a folder", () => { writeFileSync(root + "/a", ""); });
failure("rename nothing", () => { renameSync(root + "/none", root + "/other"); });
failure("folder over a full one", () => { mkdirSync(root + "/c/d", { recursive: true }); mkdirSync(root + "/e"); writeFileSync(root + "/e/f", ""); renameSync(root + "/e/f", root + "/c/f"); });
console.log("moved", existsSync(root + "/c/f"), existsSync(root + "/e/f"));

// What cannot be written can still be taken away.
writeFileSync(root + "/locked", "1");
chmodSync(root + "/locked", 0o444);
console.log("locked", (statSync(root + "/locked").mode & 0o200) === 0);
unlinkSync(root + "/locked");
console.log("times", Math.abs(statSync(state).mtimeMs - Date.now()) < 60000);

// Many threads read at once, and each one gets its own.
const numbers = [1, 2, 3, 4, 5, 6, 7, 8];
for (const number of numbers) writeFileSync(root + "/" + number, new Uint8Array(100000 * number).fill(number));
function hashOf(path: string): string {
  const open = openSync(path, "r"), hash = createHash("sha256"), chunk = new Uint8Array(7001);
  try {
    for (;;) {
      const count = readSync(open, chunk, 0, chunk.length, null);
      if (count === 0) return hash.digest("hex").slice(0, 8);
      hash.update(chunk.subarray(0, count));
    }
  } finally { closeSync(open); }
}
async function main(): Promise<void> {
  const paths = numbers.map((number) => root + "/" + number), alone = paths.map(hashOf);
  let equal = 0;
  for (let round = 0; round < 10; round++) if ((await parallel(paths, (path) => hashOf(path))).join() === alone.join()) equal++;
  console.log("threads", equal, alone.join(" "));
  rmSync(root, { recursive: true });
  console.log("gone", existsSync(root));
}
void main();
