// native:fs: synchronous calls, errors with Node's message/code/errno/syscall/
// path, callback forms (after the synchronous code), and ReadStream/WriteStream
// events. Works in a directory of its own under /tmp. Compared with Node.
import fs from "native:fs";
import path from "native:path";
import process from "native:process";
import { console } from "native:console";
import type { Buffer } from "native:buffer";
import "native:string";

const root = "/tmp/ntsc-fs-fixture-" + process.pid;
fs.rmSync(root, { recursive: true, force: true });

function failure(label: string, run: () => void): void {
  try {
    run();
    console.log(label + ": no error");
  } catch (error) {
    if (error instanceof Error) {
      const record = error as Error & { code?: string; errno?: number; syscall?: string };
      console.log(label + ": " + error.message.split(root).join("<root>") + " | " + record.code + " " + record.errno + " " + record.syscall);
    }
  }
}

console.log("mkdir recursive: " + String(fs.mkdirSync(path.join(root, "a", "b"), { recursive: true })).split(root).join("<root>"));
console.log("mkdir again: " + fs.mkdirSync(path.join(root, "a", "b"), { recursive: true }));
const file = path.join(root, "a", "note.txt");
fs.writeFileSync(file, "hello ");
fs.appendFileSync(file, "world");
console.log("read text: " + fs.readFileSync(file, "utf8"));
const bytes: Buffer = fs.readFileSync(file);
console.log("read buffer: " + bytes.length + " " + bytes[0] + " " + bytes.toString("hex"));
console.log("read latin1 option: " + fs.readFileSync(file, { encoding: "latin1" }));
const stats = fs.statSync(file);
console.log("stat file: " + stats.isFile() + " " + stats.isDirectory() + " " + stats.size);
console.log("stat dir: " + fs.statSync(path.join(root, "a")).isDirectory());
console.log("exists: " + fs.existsSync(file) + " " + fs.existsSync(path.join(root, "missing")));
console.log("throwIfNoEntry: " + fs.statSync(path.join(root, "missing"), { throwIfNoEntry: false }));
fs.writeFileSync(path.join(root, "a", "Zeta"), "z");
fs.writeFileSync(path.join(root, "a", "alpha"), "a");
console.log("readdir: " + fs.readdirSync(path.join(root, "a")).join(","));
const entries = fs.readdirSync(path.join(root, "a"), { withFileTypes: true });
console.log("dirents: " + entries.map((entry) => entry.name + (entry.isDirectory() ? "/" : "")).join(","));

const fd = fs.openSync(path.join(root, "fd.bin"), "w+");
console.log("writeSync: " + fs.writeSync(fd, "abcdef"));
const target = new Uint8Array(4);
console.log("readSync: " + fs.readSync(fd, target, 0, 4, 1) + " " + target[0] + " " + target[3]);
fs.ftruncateSync(fd, 2);
console.log("fstat size: " + fs.fstatSync(fd).size);
fs.closeSync(fd);
console.log("after truncate: " + fs.readFileSync(path.join(root, "fd.bin"), "utf8"));
fs.renameSync(path.join(root, "fd.bin"), path.join(root, "renamed.bin"));
console.log("renamed: " + fs.existsSync(path.join(root, "fd.bin")) + " " + fs.existsSync(path.join(root, "renamed.bin")));
fs.unlinkSync(path.join(root, "renamed.bin"));

failure("read missing", () => { fs.readFileSync(path.join(root, "missing.txt")); });
failure("mkdir existing", () => { fs.mkdirSync(path.join(root, "a")); });
failure("rm directory", () => { fs.rmSync(path.join(root, "a")); });
failure("rmdir not empty", () => { fs.rmdirSync(path.join(root, "a")); });
failure("rename missing", () => { fs.renameSync(path.join(root, "nope"), path.join(root, "other")); });
failure("open bad flags", () => { fs.openSync(file, "q"); });
failure("closeSync bad fd", () => { fs.closeSync(9999); });

fs.readFile(file, "utf8", (error: Error | null, text?: string) => {
  console.log("readFile callback: " + (error === null) + " " + text);
  fs.stat(path.join(root, "missing"), (statError: Error | null) => {
    console.log("stat callback error: " + (statError !== null && statError.message.split(root).join("<root>")));
    streams();
  });
});
console.log("after readFile call (sync code first)");

function streams(): void {
  const out = fs.createWriteStream(path.join(root, "stream.txt"));
  const events: string[] = [];
  out.on("open", () => { events.push("open"); });
  out.on("ready", () => { events.push("ready"); });
  out.on("finish", () => { events.push("finish"); });
  out.on("close", () => {
    events.push("close");
    console.log("write stream: " + events.join(",") + " bytesWritten=" + out.bytesWritten);
    readBack();
  });
  out.write("0123456789");
  out.write("abcdefghij");
  out.end("XYZ");
}

function readBack(): void {
  const input = fs.createReadStream(path.join(root, "stream.txt"), { highWaterMark: 8 });
  const events: string[] = [];
  const chunks: string[] = [];
  input.on("open", () => { events.push("open"); });
  input.on("ready", () => { events.push("ready"); });
  input.on("data", (chunk: Buffer) => { chunks.push(chunk.toString()); });
  input.on("end", () => { events.push("end"); });
  input.on("close", () => {
    events.push("close");
    console.log("read stream: " + events.join(",") + " chunks=" + chunks.join("|") + " bytesRead=" + input.bytesRead);
    ranged();
  });
}

function ranged(): void {
  const input = fs.createReadStream(path.join(root, "stream.txt"), { start: 5, end: 12, encoding: "utf8" });
  let text = "";
  input.on("data", (chunk: string) => { text += chunk; });
  input.on("close", () => {
    console.log("range 5..12: " + text);
    const missing = fs.createReadStream(path.join(root, "missing.txt"));
    missing.on("error", (error: Error) => {
      console.log("read stream error: " + error.message.split(root).join("<root>"));
      fs.rmSync(root, { recursive: true, force: true });
      console.log("removed: " + !fs.existsSync(root));
    });
  });
}
