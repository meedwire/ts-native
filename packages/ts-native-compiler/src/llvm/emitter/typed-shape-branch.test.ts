// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { compileToAssembly } from "../../index.ts";

const targets: { arch: "arm64" | "x86_64"; branch: string; otherwise: string }[] = [
  { arch: "arm64", branch: "cbnz x[0-9]+,", otherwise: "cbz x[0-9]+," },
  { arch: "x86_64", branch: "jnz", otherwise: "jz" },
];

for (const { arch, branch, otherwise } of targets) {
  test(arch + " structural reads and writes send non-references straight to the named fallback", () => {
    const dir = mkdtempSync(join(tmpdir(), "typed-shape-"));
    const entry = join(dir, "fields.ts");
    try {
      writeFileSync(entry, `
        import { console } from "native:console";
        interface Pair { left: number; right: number }
        function update(p: Pair): number {
          const n = p.left;
          p.right = n;
          return p.right;
        }
        console.log(update({ left: 3, right: 4 }));
      `);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel: "O2" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const asm = result.assembly;
      for (const kind of ["field", "store"]) {
        const success = branch + " [.]L_typed_" + kind + "_shape_ok_[0-9]+";
        const branches = asm.match(new RegExp(success, "g")) ?? [];
        expect(branches.length).toBeGreaterThan(0);
        const direct = new RegExp(success + "\\s+([.]L_typed_shape_not_ref_[0-9]+):", "g");
        const matches = Array.from(asm.matchAll(direct));
        expect(matches.length).toBe(branches.length);
        for (const target of matches) expect(asm).toMatch(new RegExp(`${otherwise} ${target[1]}\n`));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
}
