import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "./index.ts";

for (const arch of ["x86_64", "arm64"] as const) {
test.skipIf(process.platform !== "darwin")(`${arch} preserves nested operands, dynamic property results and string indices`, () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-x86-nested-"));
  try {
    const compiled = compileToAssembly({
      entry: resolve(import.meta.dir, "../../../fixtures/checks/targets/x86_nested_binary_abi.ts"),
      arch, platform: "darwin", format: "macho", artifactMode: "shared", optLevel: "O2",
    });
    expect(compiled.success, JSON.stringify(compiled.diagnostics)).toBe(true);
    const assembly = join(directory, "probe.s");
    const library = join(directory, "probe.dylib");
    const harness = join(directory, "host.c");
    const executable = join(directory, "host");
    writeFileSync(assembly, compiled.assembly!);
    writeFileSync(harness, `#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
int main(int argc, char **argv) {
  void *library = dlopen(argv[1], RTLD_NOW);
  if (!library) return 1;
  int (*initialize)(void) = dlsym(library, "main");
  int32_t (*rotate)(int32_t, int32_t) = dlsym(library, "ntsc_nested_rotate");
  int32_t (*property)(int32_t) = dlsym(library, "ntsc_property_probe");
  int32_t (*character)(int32_t) = dlsym(library, "ntsc_string_index_probe");
  if (!initialize || !rotate || !property || !character) return 2;
  initialize();
  uint32_t values[] = {0xefcdab89, 0x67452301, 0xffffffff, 0x80000000, 1};
  for (int i = 0; i < 5; i++) for (int shift = 1; shift < 32; shift++) {
    uint32_t value = values[i];
    uint32_t expected = (value << shift) | (value >> (32 - shift));
    if ((uint32_t)rotate((int32_t)value, shift) != expected) return 3;
  }
  int p0=property(0),p1=property(1);
  if (p0 != 22 || p1 != 33) {fprintf(stderr,"properties=%d,%d\\n",p0,p1);return 4;}
  const char *text="app.totp.v1.compiler-test.rn-windows.authentication";
  for (int i=0;i<30;i++) {
    int actual=character(i);
    if(actual != text[i+1]) {fprintf(stderr,"char index=%d actual=%d expected=%d\\n",i,actual,text[i+1]);return 5;}
  }
  return 0;
}`);
    for (const args of [["-arch", arch, "-dynamiclib", assembly, "-o", library], ["-arch", arch, "-O2", harness, "-o", executable]]) {
      const linked = spawnSync("clang", args, { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
    }
    const run = spawnSync("arch", [`-${arch}`, executable, library], { encoding: "utf8", timeout: 30000 });
    expect(run.status, run.stderr).toBe(0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 120000);

}
