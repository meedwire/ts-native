// Runs WebGPU programs compiled by ntsc for Android arm64 against the real Vulkan device of an
// adb device (the emulator, or a phone) and checks the pixels they read back. Skipped when no
// device is attached.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { adb, androidDevice, buildAndroidExecutable, runOnDevice } from "../../../scripts/android/native-android-device";

let device: string | null = null;
try {
  device = androidDevice();
} catch {
  device = null;
}

const workDir = join(tmpdir(), "ntwg-android");

function run(tool: string): string[] {
  const entry = resolve(import.meta.dir, "../tools", tool + ".ts");
  const exe = buildAndroidExecutable(entry, join(workDir, tool), "arm64");
  const result = runOnDevice(device!, exe);
  // The Mali driver of some phones dies now and then when the process ends, after the last line (a thread of its own on a destroyed mutex).
  if (result.exit !== 6 || !/_DONE\s*$/.test(result.stdout)) expect(result.exit, result.stdout).toBe(0);
  return result.stdout.trim().split("\n");
}

test("triangle on Vulkan: every probed pixel equals what Chrome's WebGPU rendered", () => {
  if (device === null) return;
  const chrome: { probes: number[][] } = JSON.parse(readFileSync(resolve(import.meta.dir, "../fixtures/wgsl/chrome-triangle.json"), "utf8"));
  const lines = run("triangle");
  expect(lines[0]).toMatch(/^ADAPTER /);
  expect(lines[lines.length - 1]).toBe("TRIANGLE_DONE");
  let compared = 0;
  for (const line of lines.filter((l) => l.startsWith("PX "))) {
    const [x, y, r, g, b, a] = line.slice(3).split(" ").map(Number) as [number, number, number, number, number, number];
    const expected = chrome.probes.find((p) => p[0] === x && p[1] === y);
    if (expected === undefined) continue;
    compared++;
    expect([r, g, b, a], line).toEqual(expected.slice(2));
  }
  expect(compared).toBeGreaterThanOrEqual(10);
}, 900000);

test("swapchain on Vulkan: the surface image equals Chrome's triangle and the frame is presented", () => {
  if (device === null) return;
  const chrome: { probes: number[][] } = JSON.parse(readFileSync(resolve(import.meta.dir, "../fixtures/wgsl/chrome-triangle.json"), "utf8"));
  const lines = run("surface-vk");
  expect(lines.join("\n")).not.toContain("ERROR");
  expect(lines).toContain("SURFACE 8 8");
  expect(lines).toContain("COMMAND_REUSE 2 1");
  expect(lines).toContain("PRESENTED yes");
  expect(lines[lines.length - 1]).toBe("SURFACE_DONE");
  let compared = 0;
  for (const line of lines.filter((l) => l.startsWith("PX "))) {
    const [x, y, r, g, b, a] = line.slice(3).split(" ").map(Number) as [number, number, number, number, number, number];
    const expected = chrome.probes.find((p) => p[0] === x && p[1] === y);
    if (expected === undefined) continue;
    compared++;
    expect([r, g, b, a], line).toEqual(expected.slice(2));
  }
  expect(compared).toBeGreaterThanOrEqual(10);
}, 900000);

test("Vulkan keeps dynamic offsets per draw and supports static descriptor groups", () => {
  if (device === null) return;
  const lines = run("d3d12-features");
  expect(lines.join("\n")).not.toContain("ERROR");
  // The half-intensity channel can round to either adjacent UNORM value.
  expect(lines.find(line => line.startsWith("FEATURE uniform "))).toMatch(/^FEATURE uniform 255 12[78] 0 255$/);
  expect(lines).toContain("FEATURE dynamic-offset-0 255 0 0 255");
  expect(lines).toContain("FEATURE dynamic-offset-256 0 0 255 255");
  // The same pool must still serve sampled images and samplers after dynamic uniforms.
  expect(lines).toContain("FEATURE multi-group-1 0 0 0 255");
  expect(lines).toContain("FEATURE multi-group-7 255 255 255 255");
  // Many small writes go with the frame, not one by one, and one larger than all the others goes too.
  for (const said of ["first 0 0 7 255", "middle 150 90 7 255", "over 9 8 200 255", "rounds 0", "large-top 50 0 0 255", "large-bottom 150 0 0 255", "after-large 1 2 3 255"]) {
    expect(lines).toContain("FEATURE uploads-" + said);
  }
  expect(lines.at(-1)).toBe("FEATURES_DONE");
}, 900000);

test("Vulkan: the pipelines of one run are there for the next, and a file that is not one is left aside", () => {
  if (device === null) return;
  const file = "/data/local/tmp/ntwg-pipelines.bin";
  adb(device, ["shell", "rm", "-f", file]);
  const first = run("pipeline-cache");
  expect(first[0]).toBe("FOUND 0");
  const kept = Number(first[1]!.replace("KEPT ", ""));
  expect(kept).toBeGreaterThan(32);
  expect(run("pipeline-cache")).toEqual(["FOUND " + kept, "KEPT " + kept]);
  adb(device, ["shell", "head -c 5000 /dev/urandom > " + file]);
  const over = run("pipeline-cache");
  expect(over[0]).toBe("FOUND 5000");
  expect(run("pipeline-cache")).toEqual(["FOUND " + kept, "KEPT " + kept]);
}, 900000);
