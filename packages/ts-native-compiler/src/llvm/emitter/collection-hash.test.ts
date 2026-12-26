// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const targets: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of targets) {
  test(arch + " Map and Set hash the stored bytes without calls per byte", () => {
    const dir = mkdtempSync(join(tmpdir(), "collection-hash-"));
    const entry = join(dir, "main.ts");
    try {
      writeFileSync(entry, `
        import { Map } from "native:map";
        import { Set } from "native:set";
        import { console } from "native:console";
        const map = new Map<string, number>();
        const set = new Set<string>();
        map.set("ação", 1);
        set.add("ação");
        console.log(map.get("ação"), set.has("ação"));
      `);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel: "O2" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const loops = result.assembly.match(/\.L_hash_bytes_(\d+)_loop:[\s\S]*?\.L_hash_bytes_\1_done:/g) ?? [];
      expect(loops.length).toBeGreaterThanOrEqual(2);
      for (const loop of loops) {
        expect(loop).not.toMatch(/\b(bl|callq?)\s/);
        expect(loop).toMatch(/\b(ldrb|movzbq|movzbl)\s/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
