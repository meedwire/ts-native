// See `./README.md` for maintenance contracts and parity rules.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

// This is a contract of the general path: the numeric lane has no tags to inspect.
const lane = process.env.NTSC_NUM_LANE;
beforeAll(() => { process.env.NTSC_NUM_LANE = "0"; });
afterAll(() => { if (lane === undefined) delete process.env.NTSC_NUM_LANE; else process.env.NTSC_NUM_LANE = lane; });

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  test(arch + " branches on comparison results without inspecting heap tags", () => {
    const dir = mkdtempSync(join(tmpdir(), "boolean-branch-"));
    const entry = join(dir, "main.ts");
    try {
      writeFileSync(entry, `
        import { console } from "native:console";
        function boundaries(a: number, b: number): number {
          if ((a === 0 || b !== 1) && !(a < b)) return 1;
          return 0;
        }
        function mixed(a: number, b: number): number {
          if ((a === 0 && b) || a) return 1;
          return 0;
        }
        console.log(boundaries(3, 2), mixed(0, 0));
      `);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel: "O2" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      function body(name: string): string {
        const start = result.assembly.indexOf("__ntsc_fn_" + name + ":");
        expect(start).toBeGreaterThanOrEqual(0);
        return result.assembly.slice(start).split(/\n\s*ret\b/)[0] ?? "";
      }
      const comparisons = body("boundaries");
      expect(comparisons).toContain(".L_past_");
      expect(comparisons).not.toMatch(/\.L_(?:logic|truth)_/);
      expect(body("mixed")).toContain(".L_truth_");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
