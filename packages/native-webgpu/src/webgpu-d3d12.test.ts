// WebGPU on Direct3D 12 on a real Windows machine (off-screen). Runs only with NTSC_WINDOWS_SSH (the ssh host) and
// NTSC_WINDOWS_DIR (a folder the test may write to) set; builds on this host and runs through scripts/windows/d3d12-prove.ts.
// What it asserts: the triangle equals fixtures/wgsl/chrome-triangle.json EXACTLY on every adapter named in
// NTSC_D3D12_ADAPTERS (default: intel,basic: hardware that rounds unorm .5 down, like the NVIDIA MX130, is reported
// by the script, not hidden here), and every feature probe equals its expected pixel.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const host = process.env.NTSC_WINDOWS_SSH;
const directory = process.env.NTSC_WINDOWS_DIR;
const root = resolve(import.meta.dir, "../../..");

test("Direct3D 12 conformance on a real Windows machine", () => {
  if (!host || !directory) return;
  const adapters = (process.env.NTSC_D3D12_ADAPTERS ?? "intel,basic").split(",");
  const run = spawnSync("bun", ["run", "scripts/windows/d3d12-prove.ts", ...adapters], { cwd: root, encoding: "utf8", timeout: 900000 });
  const differences = run.stdout.split("\n").filter((line) => line.startsWith("DIFF"));
  expect(differences).toEqual([]);
  expect(run.status, run.stderr).toBe(0);
}, 1000000);
