import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "./index.ts";

for (const arch of ["x86_64", "arm64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} materializes all 256 native bytes across shared allocator calls`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-byte-abi-"));
    try {
      const result = compileToAssembly({ entry: resolve(import.meta.dir, "../../../fixtures/checks/native-string/native_string_byte_allocation.ts"), arch, platform: "darwin", format: "macho", artifactMode: "shared" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "probe.s");
      const library = join(directory, "probe.dylib");
      const harness = join(directory, "host.c");
      const executable = join(directory, "host");
      writeFileSync(assembly, result.assembly!);
      writeFileSync(harness, `#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
int main(int argc, char **argv) {
  void *library = dlopen(argv[1], RTLD_NOW);
  if (!library) return 1;
  int (*initialize)(void) = dlsym(library, "main");
  int32_t (*probe)(int32_t) = dlsym(library, "ntsc_string_byte_probe");
  if (!initialize || !probe) return 2;
  initialize();
  for (int i = 0; i < 256; i++) {
    int actual = probe(i);
    if (actual != i) { fprintf(stderr, "byte=%d actual=%d\\n", i, actual); return 3; }
  }
  return 0;
}`);
      for (const args of [["-arch", arch, "-dynamiclib", assembly, "-o", library], ["-arch", arch, harness, "-o", executable]]) {
        const linked = spawnSync("clang", args, { encoding: "utf8" });
        expect(linked.status, linked.stderr).toBe(0);
      }
      const run = spawnSync("arch", [`-${arch}`, executable, library], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stderr).toBe(0);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
