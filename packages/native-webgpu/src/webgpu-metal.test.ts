// Runs WebGPU programs compiled by ntsc against the real Metal device and checks
// the pixels they read back. macOS only.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../../..");
const darwin = process.platform === "darwin";
const workDir = join(tmpdir(), "ntwg-msl-test");

function newest(dir: string): number {
  let m = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) m = Math.max(m, newest(p));
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) m = Math.max(m, st.mtimeMs);
  }
  return m;
}

function build(name: string): string {
  const tool = resolve(import.meta.dir, "../tools", name + ".ts");
  const out = join(workDir, name);
  if (existsSync(out) && Bun.file(out).lastModified > newest(resolve(import.meta.dir, ".."))) return out;
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", out, "--platform=darwin", "--format=macho"], { cwd: root });
  if (r.exitCode !== 0) throw new Error("could not build " + name + ": " + r.stderr.toString() + r.stdout.toString());
  return out;
}

beforeAll(() => {
  if (darwin) mkdirSync(workDir, { recursive: true });
}, 600000);

function run(name: string): string[] {
  const r = Bun.spawnSync([build(name)]);
  expect(r.exitCode, r.stderr.toString() + r.stdout.toString()).toBe(0);
  return r.stdout.toString().trim().split("\n");
}

test("triangle: pixels read back equal the analytic rasterization", () => {
  if (!darwin) return;
  const lines = run("triangle");
  expect(lines[0]).toMatch(/^ADAPTER /);
  expect(lines[lines.length - 1]).toBe("TRIANGLE_DONE");
  const size = 8;
  // Triangle in NDC: A(-1,-1) red, B(1,-1) green, C(-1,1) blue; clear color 0.2/0.4/0.6/0.8.
  const clear = [51, 102, 153, 204];
  let interior = 0;
  let outside = 0;
  for (const line of lines.filter((l) => l.startsWith("PX "))) {
    const [x, y, r, g, b, a] = line.slice(3).split(" ").map(Number) as [number, number, number, number, number, number];
    const ndcX = ((x + 0.5) / size) * 2 - 1;
    const ndcY = 1 - ((y + 0.5) / size) * 2;
    const lb = (ndcX + 1) / 2;
    const lc = (ndcY + 1) / 2;
    const la = 1 - lb - lc;
    if (la > 0 && lb > 0 && lc > 0) {
      interior++;
      const expected = [la * 255, lb * 255, lc * 255, 255];
      expect(Math.abs(r - expected[0]!), line).toBeLessThanOrEqual(1);
      expect(Math.abs(g - expected[1]!), line).toBeLessThanOrEqual(1);
      expect(Math.abs(b - expected[2]!), line).toBeLessThanOrEqual(1);
      expect(a, line).toBe(255);
    } else {
      outside++;
      expect([r, g, b, a], line).toEqual(clear);
    }
  }
  expect(interior).toBeGreaterThanOrEqual(4);
  expect(outside).toBeGreaterThanOrEqual(3);
}, 600000);

test("triangle: every probed pixel equals what Chrome's WebGPU (Dawn on Metal) rendered", () => {
  if (!darwin) return;
  const chrome: { probes: number[][] } = JSON.parse(readFileSync(resolve(import.meta.dir, "../fixtures/wgsl/chrome-triangle.json"), "utf8"));
  const lines = run("triangle").filter((l) => l.startsWith("PX "));
  let compared = 0;
  for (const line of lines) {
    const mine = line.slice(3).split(" ").map(Number);
    const theirs = chrome.probes.find((p) => p[0] === mine[0] && p[1] === mine[1]);
    expect(theirs, line).toBeDefined();
    expect(mine, line).toEqual(theirs!);
    compared++;
  }
  expect(compared).toBeGreaterThanOrEqual(7);
}, 600000);

test("a window that takes other sizes does not keep the surfaces and textures of the old ones", () => {
  if (!darwin) return;
  const lines = run("resize-surface");
  expect(lines[lines.length - 1]).toBe("RESIZE_DONE");
  const held = lines.filter((l) => l.startsWith("HELD ")).map((l) => Number(l.split(" ")[1]));
  expect(held.length).toBe(2);
  // A picture of the last size takes about 5 MB; the layer has at most three, and the last texture may still be on its way out.
  expect(held[1]!, lines.join("\n")).toBeLessThan(40);
}, 600000);
