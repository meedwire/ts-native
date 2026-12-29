// The sockets of a program that a host runs: `main` came back, and all the host does is to wait for a timer and serve it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { registerHostTickFunction } from "../timers/index.ts";

type Target = Pick<Parameters<typeof compileToAssembly>[0], "arch" | "platform" | "format" | "optLevel">;
const MAC: Target = { arch: process.arch === "arm64" ? "arm64" : "x86_64", platform: "darwin", format: "macho" };
const scratch = mkdtempSync(join(tmpdir(), "ntsc-host-loop-"));
beforeAll(() => { registerHostTickFunction("host_tick", "ran"); });
afterAll(() => {
  registerHostTickFunction("", "");
  rmSync(scratch, { recursive: true, force: true });
});

const HOST = `
import { abi, type i32 } from "native:ffi";
import { console } from "native:console";
let left = 1;
function getContentRevision(): number { return 0; }
function ran(_revision: number): void {}
function host_tick(): number { return 0; }
function host_turn(): void { host_tick(); }
function host_left(): i32 { return left; }
abi.c(host_turn);
abi.c(host_left);
abi.c(host_go);
`;
// It has no timer of its own.
const TALK = `${HOST}
import { Socket } from "native:net";
function host_go(port: i32): void {
  const socket = new Socket();
  socket.on("connect", (): void => { console.log("connect"); socket.write("hello"); });
  socket.on("data", (data: string | Uint8Array): void => { console.log("data " + String(data)); });
  socket.on("end", (): void => { console.log("end"); });
  socket.on("close", (failed: boolean): void => { console.log("close " + failed); left = 0; });
  socket.connect(port, "127.0.0.1");
}
`;
// What an app that prints does: all of it in one end(), then destroy(). And a machine that is off.
const PRINT = `${HOST}
import { Socket } from "native:net";
left = 2;
function send(name: string, port: number, bytes: Uint8Array): void {
  const socket = new Socket();
  socket.on("error", (): void => { console.log(name + " error"); });
  socket.on("close", (failed: boolean): void => { console.log(name + " close " + failed); left -= 1; });
  socket.connect(port, "127.0.0.1", (): void => {
    socket.end(bytes, (): void => { console.log(name + " sent " + socket.bytesWritten); socket.destroy(); });
  });
}
function host_go(port: i32): void {
  send("paper", port, new Uint8Array(3000000).fill(7));
  send("off", 1, new Uint8Array(10));
}
`;
// A task of a program with a socket. `randomBytes` queues its callback, when it has one: the program's loop runs that, and a task has no loop.
const TASK = `${HOST}
import { randomBytes } from "native:crypto";
import { Socket } from "native:net";
import { background } from "native:threads";
export function idle(): Socket { return new Socket(); }
left = 2;
function host_go(_port: i32): void {
  background((): number => randomBytes(8).length).then((size: number): void => { console.log("bytes " + size); left -= 1; });
  background((): number => { randomBytes(8, (): void => {}); return 1; }).then(
    (): void => { console.log("queued"); left -= 1; },
    (error: Error): void => { console.log(error.message); left -= 1; },
  );
}
`;
// Two works in slices: while one runs the other becomes due, so there is always a timer to run. A frame has to fit between them.
const SLICES = `${HOST}
import { setTimeout } from "native:timers";
import { Date } from "native:date";
let slices = 0;
function slice(): void {
  const until = Date.now() + 10;
  while (Date.now() < until) {}
  slices += 1;
  if (slices < 20) setTimeout(slice, 1);
  else if (slices === 21) { console.log("slices " + slices); left = 0; }
}
function host_go(_port: i32): void {
  // Short ones that are due together run in order.
  let order = "";
  for (let i = 0; i < 5; i += 1) setTimeout((): void => { order += i; if (i === 4) console.log(order); }, 0);
  setTimeout(slice, 0);
  setTimeout(slice, 0);
}
`;
// One of the timers fails, and it is one that repeats. The others go on, and so does it.
const FAILS = `${HOST}
import { clearInterval, setInterval, setTimeout } from "native:timers";
function failed(error: unknown): void { console.log("failed " + (error instanceof RangeError ? error.message : "?")); }
let beats = 0;
function host_go(_port: i32): void {
  const beat = setInterval((): void => {
    beats += 1;
    if (beats === 3) { clearInterval(beat); console.log("beats " + beats); left = 0; }
    throw new RangeError("beat " + beats);
  }, 5);
  setTimeout((): void => { console.log("once"); }, 7);
}
`;
const TASK_QUEUED = "[threads] a task queued work for the program's loop, and nothing runs that in a task: use the form of the function that returns the value";
// It waits as the thread of a host does, and turns only when something is ready. Its own time and turns go in the last line.
const RUN = `
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
#include <unistd.h>
int main(int count, char **given) {
  void *library = dlopen(given[1], RTLD_NOW);
  int (*start)(void) = dlsym(library, "main"), (*wait)(void) = dlsym(library, "ntsc_timer_wait_ready_host"), (*left)(void) = dlsym(library, "host_left");
  void (*go)(int) = dlsym(library, "host_go"), (*turn)(void) = dlsym(library, "host_turn");
  if (!wait) return 4;
  alarm(20);
  start();
  go(atoi(given[2]));
  int turns = 0;
  while (left()) {
    if (wait() < 1) return 3;
    turn();
    turns++;
  }
  struct rusage used;
  getrusage(RUSAGE_SELF, &used);
  fflush(stdout);
  fprintf(stderr, "%d %ld", turns, used.ru_utime.tv_sec * 1000 + used.ru_utime.tv_usec / 1000 + used.ru_stime.tv_sec * 1000 + used.ru_stime.tv_usec / 1000);
  return 0;
}
`;

function assemblyOf(name: string, source: string, target: Target): string {
  const entry = join(scratch, `${name}.ts`);
  writeFileSync(entry, source);
  const result = compileToAssembly({ entry, artifactMode: "shared", ...target });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  return result.assembly ?? "";
}

function clang(...args: string[]): void {
  const linked = Bun.spawnSync(["clang", ...args]);
  expect(linked.exitCode, linked.stderr.toString()).toBe(0);
}

/** Runs the program with a server of this process at the other end. */
async function hosted(name: string, source: string, optLevel: "O0" | "O2", serve: (socket: Socket) => void): Promise<{ lines: string[]; turns: number; busy: number }> {
  const library = join(scratch, `${name}.dylib`), host = join(scratch, "host"), code = join(scratch, `${name}.s`);
  writeFileSync(code, assemblyOf(name, source, { ...MAC, optLevel }));
  clang("-dynamiclib", "-o", library, code);
  writeFileSync(`${host}.c`, RUN);
  clang("-o", host, `${host}.c`);
  const server: Server = createServer(serve);
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  try {
    const run = Bun.spawn([host, library, String(address.port)], { stdout: "pipe", stderr: "pipe" });
    const [said, about, status] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
    expect(status, `${said}${about}`).toBe(0);
    const [turns = 0, busy = 0] = about.split(" ").map(Number);
    return { lines: said.trim().split("\n"), turns, busy };
  } finally { server.close(); }
}

for (const optLevel of ["O0", "O2"] as const) {
  test.skipIf(process.platform !== "darwin")(`a timer that fails goes to the function of the host, and the others go on (${optLevel})`, async () => {
    registerHostTickFunction("host_tick", "ran", "failed");
    try {
      const { lines } = await hosted("fails" + optLevel, FAILS, optLevel, () => {});
      expect(lines.filter((line) => line !== "once")).toEqual(["failed beat 1", "failed beat 2", "beats 3", "failed beat 3"]);
      expect(lines).toContain("once");
    } finally { registerHostTickFunction("host_tick", "ran"); }
  }, 120000);
  test.skipIf(process.platform !== "darwin")(`a host that only waits for timers gets connect, data and close, and sleeps between them (${optLevel})`, async () => {
    const { lines, turns, busy } = await hosted(`talk-${optLevel}`, TALK, optLevel, (socket) => {
      socket.once("data", (data) => {
        setTimeout(() => socket.write(`${data} one`), 400);
        setTimeout(() => socket.write("two"), 800);
        setTimeout(() => socket.end(), 1200);
      });
    });
    expect(lines).toEqual(["connect", "data hello one", "data two", "end", "close false"]);
    expect(turns).toBeLessThan(12);
    expect(busy).toBeLessThan(200);
  }, 120000);

  test.skipIf(process.platform !== "darwin")(`work in slices leaves a turn between them, and nothing is lost (${optLevel})`, async () => {
    const { lines, turns } = await hosted(`slices-${optLevel}`, SLICES, optLevel, () => {});
    expect(lines).toEqual(["01234", "slices 21"]);
    expect(turns).toBeGreaterThanOrEqual(20);
  }, 120000);

  test.skipIf(process.platform !== "darwin")(`what an app prints goes whole, and a machine that is off is an error (${optLevel})`, async () => {
    let got = 0;
    const { lines } = await hosted(`print-${optLevel}`, PRINT, optLevel, (socket) => { socket.on("data", (data) => { got += data.length; }); });
    expect(lines.sort()).toEqual(["off close true", "off error", "paper close false", "paper sent 3000000"]);
    expect(got).toBe(3000000);
  }, 120000);

  test.skipIf(process.platform !== "darwin")(`a task may use what queues only when it is given a callback, and one that queues fails with the reason (${optLevel})`, async () => {
    const { lines } = await hosted(`task-${optLevel}`, TASK, optLevel, () => {});
    expect(lines.sort()).toEqual([TASK_QUEUED, "bytes 8"]);
  }, 120000);
}

test("the same task in the other systems", () => {
  for (const target of [{ arch: "arm64", platform: "android", format: "elf" }, { arch: "x86_64", platform: "windows", format: "coff" }] satisfies Target[]) {
    for (const optLevel of ["O0", "O2"] as const) expect(assemblyOf(`task-${target.platform}-${optLevel}`, TASK, { ...target, optLevel })).toContain("ntsc_host_wait_start");
  }
}, 120000);

test("a program without sockets has none of it, and an executable has the loop itself", () => {
  const own = "ntsc_host_wait_start";
  const ticks = `${HOST}
import process from "native:process";
function host_go(): void { process.nextTick((): void => { left = 0; }); }`;
  expect(assemblyOf("ticks", ticks, MAC).includes(own)).toBe(false);
  const entry = join(scratch, "alone.ts");
  writeFileSync(entry, `import { Socket } from "native:net";\nnew Socket().destroy();\n`);
  for (const target of [MAC, { arch: "x86_64", platform: "windows", format: "coff" }] satisfies Target[]) {
    const alone = compileToAssembly({ entry, artifactMode: "executable", ...target });
    expect(alone.success).toBe(true);
    expect(alone.assembly?.includes(own)).toBe(false);
  }
  expect(assemblyOf("talk", TALK, MAC).includes(own)).toBe(true);
}, 120000);

// It is not the thread of the program: a value made there would go to a heap that the program is allocating from and collecting.
for (const target of [{ arch: "arm64", platform: "darwin", format: "macho" }, { arch: "arm64", platform: "android", format: "elf" }, { arch: "x86_64", platform: "windows", format: "coff" }] satisfies Target[]) {
  test(`the thread that waits never touches the heap (${target.platform})`, () => {
    const calls = new Map<string, string[]>();
    let current: string[] = [];
    for (const line of assemblyOf(`thread-${target.platform}`, TALK, target).split("\n")) {
      const label = /^\s*(\w+|\.?L_fn_body_\d+):/.exec(line);
      if (label !== null) calls.set(label[1] ?? "", current = []);
      const call = /^\s*(?:bl|callq?|b|jmp)\s+(\w+|\.?L_fn_body_\d+)/.exec(line);
      if (call !== null) current.push(call[1] ?? "");
    }
    const seen = new Set([calls.has("_ntsc_host_wait_main") ? "_ntsc_host_wait_main" : "ntsc_host_wait_main"]), outside = new Set<string>();
    for (const name of seen) {
      const inside = calls.get(name);
      if (inside === undefined) outside.add(name);
      else for (const callee of inside) seen.add(callee);
      if (/^_?ntsc_(?!timer_|host_wait_)/.test(name)) outside.add(name);
    }
    expect([...outside].filter((name) => !/^_?(pthread|clock|mmap|munmap|mem|poll|WaitForSingleObject|ntsc_host_entered$)/.test(name))).toEqual([]);
    expect(seen.size).toBeGreaterThan(12);
  }, 120000);
}
