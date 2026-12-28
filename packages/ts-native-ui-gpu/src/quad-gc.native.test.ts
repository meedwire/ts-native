import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TOOL = resolve(import.meta.dir, "../tools/quad-gc-burst.ts"), ROOT = resolve(import.meta.dir, "../../..");

test("frames that make megabytes of garbage do not leave the little that stays spread over the heap", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-gc-")), out = join(folder, "burst");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", TOOL, "-o", out], { cwd: ROOT });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString(), found = /^KEPT 8000 LIVE (\d+) BLOCKS (\d+)$/.exec(said.trim());
    expect(found, said).not.toBeNull();
    // Of 32 KiB. Some 3,000 today; 7,000 when a collection only went on by a fixed step for each frame.
    expect(Number(found?.[2])).toBeLessThan(4500);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
