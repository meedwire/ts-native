// Each system has its own file of native:os: a program that uses it compiles for Windows and Android without the file of refusals. Running on Windows: scripts/windows/os-prove.ts.
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/native-os/os_basics.ts");

test("Windows asks kernel32, ntdll and the registry", () => {
  const result = compileToAssembly({ entry, artifactMode: "executable", platform: "windows", arch: "x86_64", format: "coff", optLevel: "O2" });
  expect(result.diagnostics.map((one) => one.formatted)).toEqual([]);
  expect(result.importLibraries?.ntdll).toContain("RtlGetVersion");
  expect(result.assembly).toContain("Windows_NT");
  expect(result.assembly).not.toContain("não implementada nesta plataforma");
}, 60_000);

test("Android asks the kernel of Linux and says its own name", () => {
  const result = compileToAssembly({ entry, artifactMode: "shared", platform: "android", arch: "arm64", format: "elf", optLevel: "O2" });
  expect(result.diagnostics.map((one) => one.formatted)).toEqual([]);
  expect(result.assembly).toContain("uname");
  expect(result.assembly).toContain("clock_gettime");
}, 60_000);

test("Linux keeps compiling with the part it shares with Android", () => {
  const result = compileToAssembly({ entry: entry.replace("os_basics", "os_system"), artifactMode: "executable", platform: "linux", arch: "arm64", format: "elf", optLevel: "O2" });
  expect(result.diagnostics.map((one) => one.formatted)).toEqual([]);
  expect(result.assembly).toContain("/proc/uptime");
}, 60_000);
