// readFile with a callback reads in a thread: a pipe that nobody writes to yet does not hold the loop. Compared with Node.
import { chmodSync, closeSync, openSync, readFile, readSync, rmSync, writeFileSync, mkdirSync } from "native:fs";
import { spawnSync } from "native:child_process";
import process from "native:process";
import { setTimeout } from "native:timers";
import { console } from "native:console";
import type { ErrnoException } from "native:fs";
import type { Buffer } from "native:buffer";
import "native:string";

const root = "/tmp/ntsc-read-thread-" + process.pid;
rmSync(root, { recursive: true, force: true });
mkdirSync(root);
const small = root + "/small", big = root + "/big", empty = root + "/empty", pipe = root + "/pipe", locked = root + "/locked";
const line = "ação é útil 0123456789\n", text = line.repeat(20000);
writeFileSync(small, line);
writeFileSync(big, text);
writeFileSync(empty, "");
writeFileSync(locked, text);
chmodSync(locked, 0);
spawnSync("mkfifo", [pipe]);

function show(name: string, error: ErrnoException | null, data?: string | Buffer): void {
  if (error) console.log(name, error.message.split(root).join(""), error.code, error.errno, error.syscall, (error.path ?? "no path").split(root).join(""));
  else if (typeof data === "string") console.log(name, "text", data.length, data === text, data === line);
  else console.log(name, "bytes", data?.length, data?.toString("utf8") === text);
}

function attempt(name: string, run: () => void): void {
  try {
    run();
    console.log(name, "did not throw");
  } catch (error) {
    console.log(name, error instanceof Error ? error.name + ": " + error.message : "?");
  }
}

function many(): void {
  let left = 40, same = 0;
  for (let index = 0; index < 40; index++) {
    readFile(index % 2 === 0 ? big : small, "utf8", (error, data) => {
      if (error === null && data === (index % 2 === 0 ? text : line)) same += 1;
      left -= 1;
      if (left === 0) {
        console.log("many", same);
        attempt("flag", () => readFile(small, { encoding: "utf8", flag: "nothing" }, () => {}));
        rmSync(root, { recursive: true, force: true });
        console.log("FS_READ_FILE_THREAD_DONE");
      }
    });
  }
}

function descriptor(): void {
  const fd = openSync(big, "r"), start = new Uint8Array(4);
  readSync(fd, start, 0, 4, null);
  readFile(fd, (error, data) => {
    show("descriptor", error, data);
    closeSync(fd);
    many();
  });
}

const steps: [string, string][] = [["small", small], ["big", big], ["empty", empty], ["missing", root + "/missing"], ["directory", root], ["locked", locked]];
function step(index: number): void {
  const next = steps[index];
  if (next === undefined) {
    descriptor();
    return;
  }
  readFile(next[1], "utf8", (error, data) => {
    show(next[0], error, data);
    readFile(next[1], (again, bytes) => {
      show(next[0], again, bytes);
      step(index + 1);
    });
  });
}

let turns = 0;
readFile(pipe, "utf8", (error, data) => {
  show("pipe", error, data);
  console.log("turns while it waited", turns);
  step(0);
});
function turn(): void {
  turns += 1;
  if (turns < 5) setTimeout(turn, 2);
  else writeFileSync(pipe, line);
}
turn();
console.log("after the call");
