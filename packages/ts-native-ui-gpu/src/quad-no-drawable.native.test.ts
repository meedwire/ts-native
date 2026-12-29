import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TOOL = resolve(import.meta.dir, "../tools/quad-no-drawable.ts"), ROOT = resolve(import.meta.dir, "../../..");

test("a frame with no picture of the system to draw in is left for later, and the program goes on", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-no-drawable-")), out = join(folder, "tool");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", TOOL, "-o", out], { cwd: ROOT });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const ran = Bun.spawnSync([out]);
    expect(ran.stdout.toString().trim(), ran.stderr.toString()).toBe("FIRST 1 MISSED 1 AGAIN true THEN 2");
    expect(ran.exitCode).toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
