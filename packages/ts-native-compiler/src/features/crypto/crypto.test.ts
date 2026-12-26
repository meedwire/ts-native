import { expect, test } from "bun:test";
import { resolve } from "node:path";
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
