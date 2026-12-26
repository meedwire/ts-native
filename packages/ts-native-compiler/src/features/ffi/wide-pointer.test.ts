import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const folder = mkdtempSync(join(tmpdir(), "ntsc-wide-pointer-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch}: a sum on a pointer of more than 61 bits ends the program with a message`, () => {
    const result = compileToAssembly({ entry: resolve("fixtures/checks/native-ffi/native_ffi_wide_pointer_sum.ts"), arch, platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    const assembly = join(folder, `${arch}.s`), executable = join(folder, arch);
    writeFileSync(assembly, result.assembly!);
    const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 60000 });
    expect(linked.status, linked.stderr).toBe(0);
    const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
    expect(run.signal).toBe("SIGABRT");
    expect(run.stdout).toBe("before\n");
    expect(run.stderr).toContain("a pointer of C with more than 61 bits is not a number");
  }, 180000);
}
