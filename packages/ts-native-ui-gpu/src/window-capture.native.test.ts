import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
test("captureWindow: the page as it is shown, in its size or divided, without a window", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "window-capture-")), out = join(folder, "window-capture");
  try {
    // The threads and the JPEG only exist compiled.
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", resolve(import.meta.dir, "../tools/window-capture.ts"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: ROOT, env: { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" } });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString().trim();
    if (!said.startsWith("NO_ADAPTER")) expect(said).toBe("CAPTURE 1000x600 ok ok ok ok words yes then 600x360 ok ok ok ok same and 200x120 ok ok ok ok");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
