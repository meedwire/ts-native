// The memory of the process and who runs it, on the two systems that ask /proc for it. What the numbers say was read on a device next to VmRSS.
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/native-process/process_ids_hrtime_memory.ts");

test("Android asks the kernel for the memory and for the size of its pages", () => {
  const result = compileToAssembly({ entry, artifactMode: "shared", platform: "android", arch: "arm64", format: "elf", optLevel: "O2" });
  expect(result.diagnostics.map((one) => one.formatted)).toEqual([]);
  for (const part of ["/proc/self/statm", "getpagesize", "getuid", "getgid"]) expect(result.assembly).toContain(part);
}, 60_000);

test("Linux asks through the same reader", () => {
  const result = compileToAssembly({ entry, artifactMode: "executable", platform: "linux", arch: "arm64", format: "elf", optLevel: "O2" });
  expect(result.diagnostics.map((one) => one.formatted)).toEqual([]);
  for (const part of ["/proc/self/statm", "sysconf"]) expect(result.assembly).toContain(part);
}, 60_000);
