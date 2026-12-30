import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
test("the bars of the app go on to the ends of the window, and the page stays between them", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-strips-")), out = join(folder, "quad-strips");
  try {
    // JSX that draws in a texture: there is no app to open.
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", resolve(import.meta.dir, "../tools/quad-strips.ts"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: ROOT, env: { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" } });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString().trim();
    if (!said.startsWith("NO_ADAPTER")) expect(said).toBe("STRIPS 4c1d95 4c1d95 4c1d95 eeeeee ff8000 ff8000 ff8000");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
