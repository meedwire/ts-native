/** Immediate method calls retain only their environment.
 * See `./README.md` for maintenance contracts and parity rules. */
import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";

const targets: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of targets) {
  test(arch + " method calls allocate nothing where they are made", () => {
    const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/language_class_super_home.ts");
    const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    const binds = result.assembly.match(/\.L_method_call_function_(\d+):[\s\S]*?\.L_method_call_done_\1:/g) ?? [];
    expect(binds.length).toBeGreaterThan(0);
    for (const bind of binds) {
      // The only call is the one that makes a record, for a method whose body needs more than its receiver.
      expect(bind.match(/\b(?:bl|call)\s+\S+/g)?.map((call) => call.split(/\s+/)[1])).toEqual(["_ntsc_method_environment"]);
    }
  }, 30000);
}

for (const arch of targets) {
  test(arch + " makes the functions of a class in one place, not once per method", () => {
    const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/language_class_super_home.ts");
    const { success, assembly } = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
    expect(success).toBe(true);
    expect(assembly.match(/^\s*_ntsc_method_object:/gm)?.length).toBe(1);
    expect(assembly.match(/\b(?:bl|call)\s+_ntsc_method_object\b/g)?.length ?? 0).toBeGreaterThan(3);
  }, 30000);
}

test("a program without classes does not carry the maker of methods", () => {
  const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/function_default_parameters_lib.ts");
  const { success, assembly } = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(success).toBe(true);
  expect(assembly).not.toContain("_ntsc_method_object");
}, 30000);

for (const arch of targets) {
  test.skipIf(process.platform !== "darwin")(arch + " keeps the selected method across arguments and escaped captures", () => {
    const dir = mkdtempSync(join(tmpdir(), "ntsc-method-env-"));
    try {
      const entry = join(dir, "main.ts");
      writeFileSync(entry, `
        import { console } from "native:console";
        class Counter {
          value = 20;
          add(x: number): number { return this.value + x; }
          capture(x: number): () => number { return () => this.value + x; }
        }
        const target = new Counter();
        function change(): number {
          const offset = 100;
          target.add = (x: number) => x + offset;
          return 3;
        }
        const args: [number] = [4];
        const read = target.capture(...args);
        const first = target.add(change());
        const second = target.add(...args);
        target.value = 30;
        console.log(first, second, read());
      `);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const asm = join(dir, "main.s");
      const exe = join(dir, "main");
      writeFileSync(asm, result.assembly);
      const options = { timeout: 20000 };
      const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", asm, "-o", exe], options);
      expect(link.status, String(link.stderr)).toBe(0);
      const run = spawnSync("arch", ["-" + arch, exe], options);
      expect(run.status, String(run.signal) + " " + String(run.stderr)).toBe(0);
      expect(String(run.stdout).trim()).toBe("23 104 34");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
}

for (const arch of targets) {
  test(arch + " new of a derived class whose constructor only passes on calls the base's", () => {
    const dir = mkdtempSync(join(tmpdir(), "ntsc-derived-new-"));
    try {
      const entry = join(dir, "main.ts");
      writeFileSync(entry, `
        import { console } from "native:console";
        class Base { at: number; next = 1; constructor(at: number, more = 5) { this.at = at + more; } sum(): number { return this.at + this.next; } }
        class Given extends Base { constructor(at: number) { super(at); } }
        class Bare extends Given {}
        class Turned extends Base { constructor(at: number, more: number) { super(more, at); } }
        class Own extends Bare { extra = 100; override sum(): number { return super.sum() + this.extra; } }
        function given(at: number): Base { return new Given(at); }
        function bare(at: number): Base { return new Bare(at); }
        console.log(given(1).sum(), bare(2).sum(), new Turned(1, 10).sum(), new Own(3).sum(), bare(1) instanceof Given, bare(1) instanceof Bare);
      `);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      for (const name of ["given", "bare"]) {
        const body = result.assembly.match(new RegExp(`__ntsc_fn_${name}:[\\s\\S]*?\\n\\s*ret\\b`))?.[0] ?? "";
        // The instance, and nothing for the two ends of \`super\`.
        expect(body.match(/ntsc_alloc_heap/g)?.length, name).toBe(1);
      }
      if (process.platform !== "darwin") return;
      const asm = join(dir, "main.s"), exe = join(dir, "main"), options = { timeout: 20000 };
      writeFileSync(asm, result.assembly);
      const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", asm, "-o", exe], options);
      expect(link.status, String(link.stderr)).toBe(0);
      expect(String(spawnSync("arch", ["-" + arch, exe], options).stdout).trim()).toBe("7 8 12 109 true true");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
}
