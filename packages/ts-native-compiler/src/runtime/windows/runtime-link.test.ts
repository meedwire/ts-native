import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const zig = process.env.ZIG ?? "zig";
const hasZig = Bun.spawnSync([zig, "version"]).exitCode === 0;

// Evidence: this DLL image failed to link with ~22 undefined symbols (`_abort _puts _strtol mmap munmap` and
// the `ntsc_gc_*` exports) before the Windows runtime adapters and `pages.windows.ts` existed.
test.skipIf(!hasZig)("a Windows shared image links with no undefined runtime symbols", () => {
  const result = compileToAssembly({
    entry: resolve(import.meta.dir, "../../../../../fixtures/checks/targets/windows_runtime_closure.ts"),
    arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared",
  });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.assembly).not.toMatch(/call mmap|call munmap/);
  expect(result.assembly).toMatch(/call VirtualAlloc/);
  const directory = mkdtempSync(join(tmpdir(), "ntsc-win-link-"));
  try {
    const assembly = join(directory, "image.s");
    writeFileSync(assembly, result.assembly!);
    const link = Bun.spawnSync([zig, "cc", "-target", "x86_64-windows-gnu", "-shared", "-O1", assembly,
      ...result.nativeRuntimeSources!, "-o", join(directory, "image.dll")]);
    expect(new TextDecoder().decode(link.stderr)).not.toContain("undefined symbol");
    expect(link.exitCode).toBe(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 120_000);
