/** native:net on Windows: what the program imports and that it links. Running it takes a PC: scripts/windows/net-prove.ts. */
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly, type CompileOptions } from "../../index.ts";

const client = resolve(import.meta.dir, "../../../../../fixtures/checks/native-net/net_client_life.ts");
const processRuntime = resolve(import.meta.dir, "../process/runtime");
const zig = process.env.ZIG ?? "zig";
const hasZig = Bun.spawnSync([zig, "version"]).exitCode === 0;

function windows(entry: string, optLevel: CompileOptions["optLevel"] = "O0") {
  return compileToAssembly({ entry, arch: "x86_64", platform: "windows", format: "coff", artifactMode: "executable", optLevel });
}

function program<Result>(source: string, use: (entry: string) => Result): Result {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-win-net-"));
  try {
    const entry = join(directory, "entry.ts");
    writeFileSync(entry, source);
    return use(entry);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const winsock = [
  "WSAGetLastError", "WSAStartup", "accept", "bind", "closesocket", "connect", "freeaddrinfo", "getaddrinfo", "getpeername", "getsockname",
  "getsockopt", "ioctlsocket", "listen", "recv", "select", "send", "setsockopt", "shutdown", "socket",
];

const levels: CompileOptions["optLevel"][] = ["O0", "O2"];
for (const optLevel of levels) {
  // Evidence: it did not compile, "integer variadic FFI is supported only on POSIX LP64 and ARMv7 targets" (fcntl).
  test(`a client compiles over Winsock and links with nothing missing (${optLevel})`, () => {
    const result = windows(client, optLevel);
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    expect(result.importLibraries?.ws2_32).toEqual(winsock);
    expect(result.assembly).not.toMatch(/call (fcntl|poll|kevent|epoll_wait|close|unlink|isatty|lseek|__errno_location|__error)\n/);
    if (!hasZig) return;
    const directory = mkdtempSync(join(tmpdir(), "ntsc-win-net-"));
    try {
      const assembly = join(directory, "client.s");
      writeFileSync(assembly, result.assembly!);
      const link = Bun.spawnSync([zig, "cc", "-target", "x86_64-windows-gnu", "-O1", assembly, ...result.nativeRuntimeSources!, "-lws2_32", "-o", join(directory, "client.exe")]);
      expect(new TextDecoder().decode(link.stderr)).not.toContain("undefined symbol");
      expect(link.exitCode).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 240_000);
}

test("a program without sockets does not import Winsock", () => {
  const result = program(`import process from "native:process";\nimport { console } from "native:console";\nconsole.log(process.pid > 0);\n`, (entry) => windows(entry));
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(Object.keys(result.importLibraries ?? {})).not.toContain("ws2_32");
}, 60_000);

// Without this they would compile, now that sockets do, and fail when the program runs.
for (const { name, source } of [
  { name: "process.stdin", source: `import process from "native:process";\nprocess.stdin.resume();\n` },
  { name: "native:child_process", source: `import { spawn } from "native:child_process";\nspawn("cmd", ["/c", "ver"]);\n` },
]) {
  test(`${name}, which Windows does not have yet, is refused by name`, () => {
    const result = program(source, (entry) => windows(entry));
    expect(result.success).toBe(false);
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes(`${name}: ainda não existe no Windows`))).toBe(true);
  }, 60_000);
}

test("the file of Windows gives every name that the others give", () => {
  const names = (file: string) => new Set([...readFileSync(file, "utf8").matchAll(/^export (?:const|function) (\w+)/gm)].map((match) => match[1]!));
  for (const { posix, own } of [{ posix: "tcp-calls.ts", own: "tcp-calls.windows.ts" }, { posix: "tcp-os.macos.ts", own: "tcp-os.windows.ts" }, { posix: "platform.macos.ts", own: "platform.windows.ts" }]) {
    const here = names(join(processRuntime, own));
    expect([...names(join(processRuntime, posix))].filter((name) => !here.has(name) && !name.includes("_darwin_")), own).toEqual([]);
  }
});
