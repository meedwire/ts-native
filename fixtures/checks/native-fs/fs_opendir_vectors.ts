import "native:string";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import fs, {
  Dir, Dirent, closeSync, fsync, ftruncate, mkdirSync, mkdtempSync, openSync, opendir, opendirSync, read, readFileSync, readSync, readv, readvSync, rmSync, truncate, write,
  writeFileSync, writeSync, writev, writevSync,
} from "native:fs";
import type { ErrnoException } from "native:fs";
import { tmpdir } from "native:os";

const root = mkdtempSync(tmpdir() + "/ntsc-pasta-");

function plain(text: string): string {
  return text.split(root).join("RAIZ");
}

function tell(error: ErrnoException | null | undefined): string {
  if (error === null || error === undefined) return String(error);
  return [error.name, error.code ?? "-", error.syscall ?? "-", plain(error.path ?? "-"), plain(error.message)].join(" | ");
}

function attempt(label: string, call: () => void): void {
  try {
    call();
    console.log(label, "ok");
  } catch (error) {
    if (error instanceof Error) console.log(label, tell(error));
  }
}

function later(label: string, start: (done: (...parts: string[]) => void) => void): Promise<void> {
  return new Promise((resolve) => {
    let turn = "same";
    start((...parts) => {
      console.log(label, turn, parts.join(" "));
      resolve();
    });
    turn = "later";
  });
}

function show(entry: Dirent | null): string {
  if (entry === null) return "null";
  return (entry instanceof Dirent ? "" : "?") + plain(entry.parentPath) + "/" + entry.name + (entry.isDirectory() ? "/" : entry.isFile() ? "" : "?");
}

// Folders
mkdirSync(root + "/a/b/c", { recursive: true });
mkdirSync(root + "/vazia");
for (const name of ["um", "a/dois", "a/três", "a/b/quatro", "a/b/c/cinco"]) writeFileSync(root + "/" + name, name);
const plainDir = opendirSync(root);
console.log(plainDir instanceof Dir, plain(plainDir.path));
const names: string[] = [];
for (let entry = plainDir.readSync(); entry !== null; entry = plainDir.readSync()) names.push(show(entry));
console.log(names.sort().join(" "), plainDir.readSync());
plainDir.closeSync();
attempt("readSync fechada", () => { plainDir.readSync(); });
attempt("closeSync fechada", () => { plainDir.closeSync(); });
attempt("read fechada", () => { plainDir.read(() => {}); });
await later("close fechada", (done) => { plainDir.close((error) => { done(tell(error)); }); });
await plainDir.close().catch((error: ErrnoException) => { console.log("close promessa", tell(error)); });
const whole: string[] = [], deep = opendirSync(root, { recursive: true });
for await (const entry of deep) whole.push(show(entry));
console.log(whole.sort().join(" "));
attempt("depois do for await", () => { deep.closeSync(); });
const cut = opendirSync(root + "/a");
let turns = 0;
for await (const _ of cut) {
  turns += 1;
  break;
}
attempt("depois do break", () => { cut.closeSync(); });
const entries: string[] = [];
for await (const entry of opendirSync(root + "/a/b").entries()) entries.push(show(entry));
console.log(turns, entries.sort().join(" "));
const empty = opendirSync(root + "/vazia");
console.log(await empty.read());
await later("read", (done) => { empty.read((error, entry) => { done(tell(error), show(entry)); }); });
await empty.close();
attempt("opendir nada", () => { opendirSync(root + "/nada"); });
attempt("opendir arquivo", () => { opendirSync(root + "/um"); });
await later("opendir", (done) => {
  opendir(root + "/a/b", (error, dir) => {
    const found = [show(dir.readSync()), show(dir.readSync()), show(dir.readSync())].sort();
    dir.close((failure) => { done(tell(error), found.join(" "), tell(failure)); });
  });
});
await later("opendir recursive", (done) => {
  opendir(root + "/a/b", { recursive: true }, (error, dir) => {
    let count = 0;
    while (dir.readSync() !== null) count += 1;
    dir.closeSync();
    done(tell(error), String(count));
  });
});
await later("opendir nada", (done) => { opendir(root + "/nada", (error) => { done(tell(error)); }); });

// Many buffers in one call
const path = root + "/bytes", fd = openSync(path, "w+");
console.log(writevSync(fd, [Buffer.from("abc"), Buffer.alloc(0), Buffer.from("defgh")]), writevSync(fd, [Buffer.from("ij")]), writevSync(fd, [Buffer.from("XY"), Buffer.from("Z")], 1), writevSync(fd, []));
console.log(readFileSync(path, "utf8"));
const one = Buffer.alloc(3), two = Buffer.alloc(4), three = new Uint8Array(6);
console.log(readvSync(fd, [one, two, three], 0), one.toString(), two.toString(), three.join(","), readvSync(fd, [one], 99));
const middle = Buffer.from("..........");
console.log(readvSync(fd, [middle.subarray(2, 4), middle.subarray(6, 9)], 0), middle.toString());
await later("writev", (done) => { writev(fd, [Buffer.from("12"), Buffer.from("34")], 0, (error, count, list) => { done(tell(error), String(count), String(list.length)); }); });
await later("writev no fim", (done) => { writev(fd, [Buffer.from("k")], (error, count) => { done(tell(error), String(count)); }); });
await later("readv", (done) => { readv(fd, [one, two], 0, (error, count, list) => { done(tell(error), String(count), list[0].toString(), list[1].toString()); }); });
await later("readv no fim", (done) => { readv(fd, [one, two], (error, count) => { done(tell(error), String(count)); }); });

// The callback forms over an open file
const room = Buffer.alloc(8, ".");
await later("read", (done) => { read(fd, room, 1, 4, 2, (error, count, buffer) => { done(tell(error), String(count), buffer.toString(), String(buffer === room)); }); });
await later("read opções", (done) => { read(fd, room, { offset: 6, position: 0 }, (error, count, buffer) => { done(tell(error), String(count), buffer.toString()); }); });
await later("read no fim", (done) => { read(fd, room, (error, count) => { done(tell(error), String(count)); }); });
await later("write texto", (done) => { write(fd, "olá", 0, (error, count, text) => { done(tell(error), String(count), text); }); });
await later("write texto hex", (done) => { write(fd, "4142", 4, "hex", (error, count, text) => { done(tell(error), String(count), text); }); });
await later("write bytes", (done) => { write(fd, Buffer.from("wxyz"), 1, 2, 6, (error, count, buffer) => { done(tell(error), String(count), buffer.toString()); }); });
await later("write no fim", (done) => { write(fd, "!", (error, count) => { done(tell(error), String(count)); }); });
console.log(readFileSync(path, "utf8"));
await later("fsync", (done) => { fsync(fd, (error) => { done(tell(error)); }); });
await later("ftruncate", (done) => { ftruncate(fd, 5, (error) => { done(tell(error), readFileSync(path, "utf8")); }); });
await later("truncate", (done) => { truncate(path, 3, (error) => { done(tell(error), readFileSync(path, "hex")); }); });
await later("truncate 0", (done) => { truncate(path, (error) => { done(tell(error), String(readFileSync(path).length)); }); });
await later("truncate nada", (done) => { truncate(root + "/nada", 1, (error) => { done(tell(error)); }); });
closeSync(fd);
await later("read fechado", (done) => { read(fd, room, 0, 1, 0, (error, count, buffer) => { done(tell(error), String(count), String(buffer === room)); }); });
await later("write fechado", (done) => { write(fd, "x", (error, count) => { done(tell(error), String(count)); }); });
await later("fsync fechado", (done) => { fsync(fd, (error) => { done(tell(error)); }); });
attempt("readv fechado", () => { readvSync(fd, [one]); });
attempt("writev fechado", () => { writevSync(fd, [one]); });

// The default object has them too
const again = fs.openSync(path, "w+");
fs.writevSync(again, [Buffer.from("fim")]);
fs.accessSync(path, fs.constants.R_OK);
console.log(fs.readFileSync(path, "utf8"), fs.constants.COPYFILE_EXCL, fs.constants.COPYFILE_FICLONE, fs.constants.COPYFILE_FICLONE_FORCE, writeSync(again, "."), readSync(again, room, 0, 1, 0));
fs.closeSync(again);
rmSync(root, { recursive: true });
console.log(fs.existsSync(root));
