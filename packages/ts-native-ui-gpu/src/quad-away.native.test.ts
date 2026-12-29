import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { androidDevice } from "../../../scripts/android/native-android-device";

const TOOLS = resolve(import.meta.dir, "../tools"), ROOT = resolve(import.meta.dir, "../../..");
// JSX that draws in a texture: there is no app to open.
const env = { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" };
function check(said: string): void {
  const both = "left ff8000 right 0040ff textures 2", gone = "left ffffff right 0040ff textures";
  expect(said.trim().split("\n").filter((line) => !line.startsWith("AWAY turn"))).toEqual([
    `AWAY both ${both} reads 2`, `AWAY rested ${both} reads 2`, `AWAY one ${gone} 2 reads 2`, `AWAY given ${gone} 1 reads 2`, `AWAY again ${both} reads 22`, `AWAY last ${gone} 2 reads 22`,
  ]);
  const turns = said.split("\n").filter((line) => line.startsWith("AWAY turn"));
  expect(turns.map((line) => line.replace(/ reads \d+$/, ""))).toEqual(turns.map((_, i) => `AWAY turn ${i % 2 === 0 ? both : gone + " 2"}`));
}

test("a picture that left the page gives its texture back, and is drawn again when it returns", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-away-")), out = join(folder, "quad-away");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", join(TOOLS, "quad-away.ts"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: ROOT, env });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString();
    if (!said.startsWith("NO_ADAPTER")) check(said);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);

test("the same by Vulkan, on an Android device on adb", () => {
  let phone: string;
  try {
    phone = androidDevice();
  } catch {
    return;
  }
  const ran = Bun.spawnSync(["bun", "scripts/android/run-on-art.ts", join(TOOLS, "quad-away-art.ts"), `--serial=${phone}`], { cwd: ROOT, env }), said = ran.stdout.toString();
  expect(ran.exitCode, said + ran.stderr.toString()).toBe(0);
  // The driver of some phones speaks too.
  check(said.split("\n").filter((line) => /^AWAY /.test(line)).join("\n"));
}, 600000);
