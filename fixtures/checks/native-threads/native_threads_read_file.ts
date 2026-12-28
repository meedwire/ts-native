// The program reads files with `readFile`, each in a thread of the system, while tasks of native:threads read the same files with
// `readFileSync` and make garbage: each answer goes to who asked for it. Then the program leaves with a read going on.
import { console } from "native:console";
import { background, worker } from "native:threads";
import { mkdirSync, readFile, readFileSync, rmSync, writeFileSync } from "native:fs";
import process from "native:process";
import { setInterval, clearInterval } from "native:timers";
import type { Buffer } from "native:buffer";
import "native:string";

const root = "/tmp/ntsc-threads-read-" + process.pid;
rmSync(root, { recursive: true, force: true });
mkdirSync(root);
const files = Array.from({ length: 6 }, (_, index) => root + "/" + index), size = 700_000;
files.forEach((path, index) => writeFileSync(path, String(index).repeat(size + index)));

/** How many bytes of a file are not the one it was made of. */
function wrongIn(data: Buffer, index: number): number {
  let wrong = data.length === size + index ? 0 : 1;
  for (let at = 0; at < data.length; at += 97) if (data[at] !== 48 + index) wrong += 1;
  return wrong;
}

function read(index: number): Promise<number> {
  return new Promise((done) => readFile(files[index]!, (error, data) => done(error ? 1 : wrongIn(data, index))));
}

/** In a thread: the same files, among lists that die. */
function readHere(paths: readonly string[], seed: number): number {
  let wrong = 0;
  for (let round = 0; round < 12; round++) {
    const index = (round + seed) % paths.length, dying: string[] = [];
    for (let i = 0; i < 2000; i++) dying.push("d" + i + seed);
    wrong += wrongIn(readFileSync(paths[index]!), index) + (dying.length === 2000 ? 0 : 1);
  }
  return wrong;
}

async function main(): Promise<void> {
  let ticks = 0, wrong = 0, answers = 0;
  const timer = setInterval(() => { ticks += 1; }, 1);
  const counting = worker(() => { let calls = 0; return (path: string) => { calls += 1; return readFileSync(path).length * 0 + calls; }; });
  for (let round = 0; round < 8; round++) {
    const reads = Array.from({ length: 12 }, (_, index) => read((index + round) % files.length));
    const tasks = Array.from({ length: 4 }, (_, seed) => background(() => readHere(files, seed + round)));
    const calls = files.map((path) => counting.send(path));
    for (const one of await Promise.all([...reads, ...tasks])) { wrong += one; answers += 1; }
    if ((await Promise.all(calls)).at(-1) !== (round + 1) * files.length) wrong += 1;
  }
  counting.close();
  clearInterval(timer);
  console.log("answers", answers, "wrong", wrong, "the loop turned", ticks > 0);
  for (const path of files) readFile(path, () => console.log("too late"));
  console.log("NATIVE_THREADS_READ_FILE_DONE");
  process.on("exit", () => rmSync(root, { recursive: true, force: true }));
  process.exit(0);
}
void main();
