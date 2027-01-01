import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
test("what has a filter keeps its picture while it scrolls, and looks as one made in that frame", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-kept-")), out = join(folder, "quad-kept");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", resolve(import.meta.dir, "../tools/quad-kept.tsx"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: ROOT, env: { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" } });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString().trim();
    if (said.startsWith("NO_ADAPTER")) return;
    const lines = said.split("\n");
    // Five patches: three filters and two backdrops in them. None is cut by the end of the page. A place on the screen is a number of 32 bits for the
    // GPU, that rounds in another way somewhere else: a level of 255, in a few bytes.
    expect(lines[0]).toMatch(/^KEPT scrolls made 5 0 0 0 0 0 apart [01] \d$/);
    expect(lines[1]).toMatch(/^KEPT leaves made( [0-3]){30} apart [01] \d$/);
    // The bar shows what goes by under it: it alone is made again.
    expect(lines[2]).toMatch(/^KEPT below made 6 [01] 1 1 1 1 apart [01] \d$/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
