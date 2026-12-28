/**
 * What one request costs a `native:http` server, in instructions of the whole process (kernel side included), and that the
 * memory stays where it was. Instructions, not time: they hardly move with the load of the machine. The cost is the difference
 * between two amounts of requests, so starting the program and warming up do not count.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../../../..");
const MEASURES = process.platform === "darwin" && process.arch === "arm64";
/** Lower them with each gain; Bun's own `Bun.serve` costs about 38 000 here, and answering from the bare event loop 34 000. */
const CEILING = { http: 230_000, net: 65_000 };
const CONNECTIONS = 8, WARM = 6_000, REQUESTS = 12_000;

const SOURCES = {
  http: `import http from "native:http";
import { console } from "native:console";
import process from "native:process";
const server = http.createServer((_request, response) => { response.end("ok"); });
server.listen(Number(process.argv[2]), "127.0.0.1", () => { console.log("ready"); });
`,
  net: `import net from "native:net";
import { console } from "native:console";
import process from "native:process";
const server = net.createServer((socket) => {
  socket.on("data", () => { socket.write("HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\n\\r\\nok"); });
  socket.on("error", () => {});
});
server.listen(Number(process.argv[2]), "127.0.0.1", () => { console.log("ready"); });
`,
};
const REQUEST = "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nUser-Agent: cost\r\nAccept: */*\r\nAccept-Encoding: gzip\r\nConnection: keep-alive\r\n\r\n";

let folder = "";
beforeAll(() => { folder = mkdtempSync(join(tmpdir(), "http-cost-")); });
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });

/** `requests` answered over CONNECTIONS kept connections, one at a time on each. */
async function drive(port: number, requests: number): Promise<void> {
  let left = requests;
  await Promise.all(Array.from({ length: CONNECTIONS }, () => new Promise<void>((done, fail) => {
    const socket = connect(port, "127.0.0.1");
    const next = (): void => {
      if (left-- > 0) socket.write(REQUEST);
      else socket.end();
    };
    socket.setNoDelay(true);
    socket.on("connect", next);
    socket.on("data", (chunk) => { if (chunk.toString("latin1").endsWith("\r\n\r\nok")) next(); else fail(new Error(`answer in pieces: ${chunk}`)); });
    socket.on("close", () => done());
    socket.on("error", fail);
  })));
}

/** Where ri_phys_footprint and ri_instructions are in `struct rusage_info_v4`, in words of 8 bytes. */
const FOOTPRINT = 9, INSTRUCTIONS = 31;

/** proc_pid_rusage(RUSAGE_INFO_V4): the instructions retired and the memory charged to a process. */
function usage(pid: number): { instructions: number; megabytes: number } {
  const system = dlopen("/usr/lib/libproc.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
  const info = new BigUint64Array(64);
  const status = system.symbols.proc_pid_rusage(pid, 4, ptr(info));
  system.close();
  if (status !== 0) throw new Error(`proc_pid_rusage: ${status}`);
  return { instructions: Number(info[INSTRUCTIONS]), megabytes: Number(info[FOOTPRINT]) / 1048576 };
}

function freePort(): Promise<number> {
  return new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => done(typeof address === "object" && address !== null ? address.port : 0));
    });
  });
}

function started(server: ChildProcess): Promise<void> {
  return new Promise((done, fail) => {
    server.stdout?.once("data", () => done());
    server.once("exit", (code) => fail(new Error(`the server ended: ${code}`)));
  });
}

for (const name of ["http", "net"] as const) {
  test.skipIf(!MEASURES)(`a request to a native:${name} server stays under its ceiling, and leaves no memory behind`, async () => {
    const source = join(folder, `${name}.ts`), program = join(folder, name);
    writeFileSync(source, SOURCES[name]);
    const compiled = spawnSync("bun", ["run", "cli.ts", "compile", source, "-o", program, "-O2"], { cwd: ROOT, encoding: "utf8" });
    if (compiled.status !== 0) throw new Error(compiled.stdout + compiled.stderr);
    const port = await freePort();
    const server = spawn(program, [String(port)], { stdio: ["ignore", "pipe", "inherit"] });
    try {
      await started(server);
      const pid = server.pid ?? 0;
      await drive(port, WARM);
      const before = usage(pid);
      await drive(port, REQUESTS);
      const after = usage(pid);
      const cost = Math.round((after.instructions - before.instructions) / REQUESTS), grown = after.megabytes - before.megabytes;
      console.log(`native:${name}: ${cost} instructions per request, ${after.megabytes.toFixed(1)} MB (${grown.toFixed(2)} more)`);
      expect(cost).toBeGreaterThan(10_000);
      expect(cost).toBeLessThan(CEILING[name]);
      expect(grown).toBeLessThan(2);
    } finally {
      server.kill("SIGKILL");
    }
  }, 600_000);
}
