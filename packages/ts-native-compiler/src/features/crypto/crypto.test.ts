import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

for (const arch of ["arm64", "x86_64"] as const) {
  test(`native:crypto lowers to local hardware helpers on ${arch}`, () => {
    const entry = resolve("fixtures/checks/native-crypto/kernels.ts");
    const compiled = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
    expect(compiled.success).toBe(true);
    expect(compiled.assembly).not.toContain("__ntsc_crypto_");
    expect(compiled.assembly).toContain("_ntsc_crypto_ghash:");
    expect(compiled.assembly).toContain(arch === "arm64" ? "pmull2" : "pclmulqdq");
    expect(compiled.assembly).toContain(arch === "arm64" ? "aesmc" : "aesenclast");
  });
}

/** The assembly of a program with these lines, from a folder of its own beside the fixtures. */
function assemblyOf(lines: string): string {
  const folder = mkdtempSync(resolve("fixtures/checks/native-crypto/.weave-"));
  try {
    const entry = join(folder, "entry.ts");
    writeFileSync(entry, `import { console } from "native:console";\n${lines}\n`);
    const compiled = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
    expect(compiled.success).toBe(true);
    return compiled.assembly;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("scryptSync and the default object are woven only for who imports them", () => {
  const hash = assemblyOf('import { createHash } from "native:crypto"; console.log(createHash("md5").update("a").digest("hex"));');
  expect(hash).not.toContain("scryptRomixRaw");
  const named = assemblyOf('import { scryptSync } from "native:crypto"; console.log(scryptSync("a", "b", 8).toString("hex"));');
  expect(named).toContain("scryptRomixRaw");
  const whole = assemblyOf('import * as crypto from "native:crypto"; console.log(crypto.scryptSync("a", "b", 8).toString("hex"));');
  expect(whole).toContain("scryptRomixRaw");
}, 180_000);
