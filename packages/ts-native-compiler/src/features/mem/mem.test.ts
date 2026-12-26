import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { spawnSync } from "node:child_process";
import { expect, test } from "bun:test";
import { compileToAssembly } from "../../index.ts";

test("mem feature contract scaffold", () => {
  const contractPath = resolve(import.meta.dir, "feature.contract.json");
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as {
    id: string;
    slug: string;
    registrySymbol: string;
  };
  expect(contract.id).toBe("native:mem");
  expect(contract.slug).toBe("mem");
  expect(contract.registrySymbol).toBe("nativeMemFeature");
});

test("native:mem lowers to inline sized loads/stores (no runtime symbol)", () => {
  const entry = resolve(
    import.meta.dir,
    "../../../../../fixtures/checks/native-mem/mem_width_roundtrip.ts",
  );
  const result = compileToAssembly({ entry });
  expect(result.success).toBe(true);
  // mem.* is an emitter-inlined lane: no __ntsc_mem_* runtime call may survive
  // into the assembly (there is no C or TS runtime module backing it).
  expect(result.assembly).not.toContain("__ntsc_mem_read");
  expect(result.assembly).not.toContain("__ntsc_mem_write");
});

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} nested copy/fill preserves operands and evaluates each once`, () => {
    const directory = resolve("out/typed-core/mem-nested-operands");
    mkdirSync(directory, { recursive: true });
    const entry = resolve("fixtures/checks/native-mem/mem_nested_operands.ts");
    const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    const assembly = resolve(directory, `${arch}.s`);
    const executable = resolve(directory, arch);
    writeFileSync(assembly, result.assembly!);
    const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
    expect(link.status, link.stderr).toBe(0);
    const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000, maxBuffer: 65536 });
    writeFileSync(resolve(directory, `${arch}.run.log`), `${run.stdout}${run.stderr}`);
    expect(run.status, `${run.signal}: ${run.stderr}`).toBe(0);
    expect(run.stdout.trim()).toBe("MEM_NESTED_OPERANDS_PASS");
  }, 120000);
}
