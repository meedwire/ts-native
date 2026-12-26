import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { androidDevice, buildAndroidExecutable, runOnDevice } from "../../../scripts/android/native-android-device";

test("opening makes no program of the GPU: each comes with the first frame that draws with it, or one at a time at rest", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-programs-")), out = join(folder, "quad-programs");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", resolve(import.meta.dir, "../tools/quad-programs.ts"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: resolve(import.meta.dir, "../../..") });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    expect(Bun.spawnSync([out]).stdout.toString().trim().split("\n")).toEqual(["START 0 OF 13", "AFTER 13 IN 13", "AGAIN false"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);

test("Vulkan makes each stage once, however many programs draw with it", () => {
  let phone: string;
  try {
    phone = androidDevice();
  } catch {
    return;
  }
  const folder = mkdtempSync(join(tmpdir(), "quad-stages-"));
  try {
    const ran = runOnDevice(phone, buildAndroidExecutable(resolve(import.meta.dir, "../tools/quad-stages.ts"), join(folder, "quad-stages"), "arm64"));
    expect(ran.exit, ran.stdout).toBe(0);
    expect(ran.stdout.trim().split("\n")).toEqual(["START 0", "PROGRAMS 13 STAGES 12 OF 12"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);
