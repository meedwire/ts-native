// Differential test against Tint (Chrome's WGSL compiler).
//
// `fixtures/wgsl/tint-verdicts.json` records, for every program of the corpora,
// whether Tint accepts it (generated in a browser, see diff-corpus.ts). The
// checker must agree, except for the explicit gaps listed below; a gap that
// starts agreeing must be removed from the list.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";
import { writeMsl } from "./msl.ts";
import { ACCEPT_CORPUS, REJECT_CORPUS } from "./corpus.ts";
import { DIFF_CORPUS } from "./diff-corpus.ts";

const fixtures = resolve(import.meta.dir, "../../fixtures/wgsl");
const verdicts: Record<string, { ok: boolean; message?: string }> = JSON.parse(readFileSync(join(fixtures, "tint-verdicts.json"), "utf8")).verdicts;

interface Item {
  name: string;
  source: string;
}

const items: Item[] = [];
for (const n of ["ui-box", "ui-text", "ui-image"]) items.push({ name: "fixture:" + n, source: readFileSync(join(fixtures, n + ".wgsl"), "utf8") });
for (const c of ACCEPT_CORPUS) items.push({ name: "accept:" + c.name, source: c.source });
REJECT_CORPUS.forEach((source, i) => items.push({ name: "reject:" + i, source }));
for (const c of DIFF_CORPUS) items.push({ name: "diff:" + c.name, source: c.source });

// Tint accepts these; this translator does not support the feature yet.
const NOT_SUPPORTED: Record<string, string> = {
  "diff:ep-compute": "compute entry points",
  "diff:ep-compute-builtins": "compute entry points",
  "diff:unsupported-loop": "loop statements",
  "diff:unsupported-loop-continuing": "loop statements",
  "diff:unsupported-override": "override declarations",
  "diff:unsupported-ptr": "pointer types",
  "diff:unsupported-atomic": "atomic types",
  "diff:unsupported-storage": "storage buffers",
  "diff:unsupported-workgroup": "workgroup variables",
  "diff:unsupported-const-assert": "const_assert",
  "diff:unsupported-diagnostic-attr": "@diagnostic attributes",
};

// This translator accepts these; Tint rejects them. Accepting more than the spec
// allows cannot break a valid program, but the gap is tracked.
const TOO_PERMISSIVE: Record<string, string> = {
  "diff:derivative-nonuniform": "derivative_uniformity analysis is not implemented",
  "diff:sample-nonuniform": "derivative_uniformity analysis is not implemented",
};

test("every corpus entry has a recorded Tint verdict", () => {
  const missing = items.filter((i) => verdicts[i.name] === undefined).map((i) => i.name);
  expect(missing).toEqual([]);
});

test("the checker agrees with Tint, except for the listed gaps", () => {
  const unexpected: string[] = [];
  for (const it of items) {
    const tint = verdicts[it.name]!;
    const mine = analyzeWgsl(it.source);
    const known = NOT_SUPPORTED[it.name] !== undefined || TOO_PERMISSIVE[it.name] !== undefined;
    if (mine.ok === tint.ok) {
      if (known) unexpected.push(it.name + ": now agrees with Tint, remove it from the gap list");
      continue;
    }
    if (known) {
      if (NOT_SUPPORTED[it.name] !== undefined && (mine.ok || !tint.ok)) unexpected.push(it.name + ": listed as not-supported but the verdicts do not match that");
      if (TOO_PERMISSIVE[it.name] !== undefined && (!mine.ok || tint.ok)) unexpected.push(it.name + ": listed as too-permissive but the verdicts do not match that");
      continue;
    }
    unexpected.push(
      it.name + ": Tint " + (tint.ok ? "accepts" : "rejects (" + tint.message + ")") + " but the checker " + (mine.ok ? "accepts" : "rejects (" + formatDiagnostic(mine.diagnostics[0]!) + ")"),
    );
  }
  expect(unexpected).toEqual([]);
});

// ---- the MSL of every program both sides accept must compile in Metal -------------------------

const darwin = process.platform === "darwin";
const root = resolve(import.meta.dir, "../../../..");
const workDir = join(tmpdir(), "ntwg-msl-test");
const checker = join(workDir, "msl-check");

beforeAll(() => {
  if (!darwin) return;
  mkdirSync(workDir, { recursive: true });
  const tool = resolve(import.meta.dir, "../../tools/msl-check.ts");
  if (existsSync(checker) && Bun.file(checker).lastModified > Bun.file(tool).lastModified) return;
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", checker, "--platform=darwin", "--format=macho"], { cwd: root });
  if (r.exitCode !== 0) throw new Error("could not build msl-check: " + r.stderr.toString() + r.stdout.toString());
}, 300000);

test("MSL for every accepted program compiles in Metal", () => {
  if (!darwin) return;
  let compiled = 0;
  const failures: string[] = [];
  for (const it of items) {
    if (!verdicts[it.name]!.ok) continue;
    const a = analyzeWgsl(it.source);
    if (!a.ok) continue;
    const r = writeMsl(a.checked!);
    if (!r.ok) {
      failures.push(it.name + ": writer: " + r.diagnostics.map((d) => formatDiagnostic(d)).join("; "));
      continue;
    }
    const path = join(workDir, "diff-" + it.name.replace(/[^A-Za-z0-9]/g, "_") + ".metal");
    writeFileSync(path, r.code);
    const out = Bun.spawnSync([checker, path]).stdout.toString().trim();
    compiled++;
    if (!out.startsWith("MSL_OK") || out.indexOf("MSL_WARN") >= 0) failures.push(it.name + ": " + out.split("\n")[0]);
  }
  expect(failures).toEqual([]);
  expect(compiled).toBeGreaterThanOrEqual(100);
}, 300000);
