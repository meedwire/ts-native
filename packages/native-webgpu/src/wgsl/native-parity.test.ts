// Runs the translator compiled by ntsc and compares it with the same translator
// under Bun: generated MSL and diagnostics must be identical. This is the check
// that the translator really works as ts-native code, not only as Bun code.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";
import { writeMsl } from "./msl.ts";
import { ACCEPT_CORPUS, REJECT_CORPUS } from "./corpus.ts";

const root = resolve(import.meta.dir, "../../../..");
const darwin = process.platform === "darwin";
const workDir = join(tmpdir(), "ntwg-msl-test");
const tool = resolve(import.meta.dir, "../../tools/wgsl-to-msl.ts");
const binary = join(workDir, "wgsl-to-msl");

function newestSource(): number {
  let newest = Bun.file(tool).lastModified;
  for (const f of readdirSync(import.meta.dir)) {
    if (f.endsWith(".ts") && !f.endsWith(".test.ts")) newest = Math.max(newest, statSync(join(import.meta.dir, f)).mtimeMs);
  }
  return newest;
}

beforeAll(() => {
  if (!darwin) return;
  mkdirSync(workDir, { recursive: true });
  if (existsSync(binary) && Bun.file(binary).lastModified > newestSource()) return;
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", binary, "--platform=darwin", "--format=macho"], { cwd: root });
  if (r.exitCode !== 0) throw new Error("could not build wgsl-to-msl: " + r.stderr.toString() + r.stdout.toString());
}, 600000);

function native(source: string): { stdout: string; exitCode: number } {
  const r = Bun.spawnSync([binary, source]);
  return { stdout: r.stdout.toString(), exitCode: r.exitCode ?? -1 };
}

function bunLines(source: string): { code: string; errors: string[] } {
  const a = analyzeWgsl(source);
  if (!a.ok) return { code: "", errors: a.diagnostics.map((d) => "WGSL_ERROR " + formatDiagnostic(d)) };
  const r = writeMsl(a.checked!);
  if (!r.ok) return { code: "", errors: r.diagnostics.map((d) => "MSL_WRITE_ERROR " + formatDiagnostic(d)) };
  return { code: r.code, errors: [] };
}

const fixtures = ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"].map((name) => ({
  name,
  source: readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8"),
}));

test("native translator emits the same MSL as Bun for the accepted corpus", () => {
  if (!darwin) return;
  for (const c of [...fixtures, ...ACCEPT_CORPUS]) {
    const expected = bunLines(c.source);
    expect(expected.errors).toEqual([]);
    const got = native(c.source);
    expect(got.exitCode, c.name).toBe(0);
    expect(got.stdout.trimEnd(), c.name).toBe(expected.code.trimEnd());
  }
});

test("native translator reports the same diagnostics (or MSL) as Bun for the second corpus", () => {
  if (!darwin) return;
  let errors = 0;
  for (const source of REJECT_CORPUS) {
    const expected = bunLines(source);
    const got = native(source);
    if (expected.errors.length > 0) {
      errors++;
      expect(got.exitCode, source).toBe(1);
      expect(got.stdout.trimEnd().split("\n"), source).toEqual(expected.errors);
    } else {
      expect(got.exitCode, source).toBe(0);
      expect(got.stdout.trimEnd(), source).toBe(expected.code.trimEnd());
    }
  }
  expect(errors).toBeGreaterThanOrEqual(15);
});
