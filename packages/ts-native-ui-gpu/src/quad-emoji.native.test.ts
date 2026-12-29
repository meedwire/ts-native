import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { androidDevice } from "../../../scripts/android/native-android-device";

const TOOLS = resolve(import.meta.dir, "../tools"), ROOT = resolve(import.meta.dir, "../../..");
// JSX that draws in a texture: there is no app to open.
const env = { ...process.env, NTSC_ALLOW_NO_PROVIDER: "1" };
function check(said: string): void {
  expect(said.trim().split("\n").map((line) => line.replace(/ worst \d+/, ""))).toEqual([
    "EMOJI none colored 0 apart 0 no sheet",
    ...["plain", "faded", "shadow", "soft", "cut", "turned", "group", "gray", "blur", "soft", "turned"].map((name) => `EMOJI ${name} colored 2 apart 0`),
    "PROGRAMS 13",
  ]);
}

test("a letter in color is the same by the GPU and by the pixels of the tests, and its sheet comes with the first one", () => {
  if (process.platform !== "darwin") return;
  const folder = mkdtempSync(join(tmpdir(), "quad-emoji-")), out = join(folder, "quad-emoji");
  try {
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", join(TOOLS, "quad-emoji.ts"), "-o", out, "--platform=darwin", "--format=macho"], { cwd: ROOT, env });
    expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
    const said = Bun.spawnSync([out]).stdout.toString();
    if (!said.startsWith("NO_ADAPTER")) check(said);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 600000);

test("a letter in color is the same by Vulkan, on an Android device on adb", () => {
  let phone: string;
  try {
    phone = androidDevice();
  } catch {
    return;
  }
  const ran = Bun.spawnSync(["bun", "scripts/android/run-on-art.ts", join(TOOLS, "quad-emoji-art.ts"), `--serial=${phone}`], { cwd: ROOT, env }), said = ran.stdout.toString();
  expect(ran.exitCode, said + ran.stderr.toString()).toBe(0);
  // The driver of some phones speaks too.
  check(said.split("\n").filter((line) => /^(EMOJI|PROGRAMS) /.test(line)).join("\n"));
}, 600000);
