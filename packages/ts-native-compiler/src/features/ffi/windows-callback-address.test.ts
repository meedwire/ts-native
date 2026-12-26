import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

test("Windows addressOf selects a public ABI callback while symbolAddress keeps the private symbol", () => {
  const result = compileToAssembly({
    entry: resolve(import.meta.dir, "../../../../../fixtures/checks/targets/windows_shared_abi.ts"),
    arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared",
  });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.assembly).toMatch(/leaq ntsc_windows_probe\(%rip\)/);
  expect(result.assembly).toMatch(/lea _ntsc_windows_probe\(%rip\)/);
});
