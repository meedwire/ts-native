#!/usr/bin/env bun
/**
 * The yardstick for Node compatibility: every ported Node test
 * (`tests/node/parallel/*.ts`) runs in Node first — a port is only valid when
 * Node passes it — and then compiled by ts-native. The report gives, per
 * module, how many of the upstream Node tests pass with ts-native.
 *
 *   bun run scripts/node-compat/node-compat-ported.ts [--module=http] [--filter=listening,agent-close] [--failing] [--jobs=6]
 *
 * Tests run in parallel (`--jobs`, default 6): each one is its own Node run,
 * compilation and native run, and the servers in them listen on port 0.
 *
 * Between milestones a subset is enough: `--filter` takes comma-separated
 * substrings and `--failing` keeps only the tests that did not pass in the
 * last full report. A subset run writes `report-subset.json`; `report.json`
 * is the full run. The Node verdict of a port is cached by the hash of the
 * test, the common helpers and the loader (`--no-node-cache` reruns Node).
 *
 * Tests in `tests/node/out-of-scope.json` (out of the goal: Node dynamism or an
 * API ts-native decided not to offer) are NOT executed: they are listed and
 * counted, and leave the denominator of "% in-scope" (the raw % stays too).
 * `--include-out-of-scope` runs them anyway (diagnosis), EXCEPT the `execpath-interpreter` ones: a test
 * that mentions `process.execPath`/`argv[0]`/`argv0`/`execArgv` is detected by `out-of-scope.ts` and never
 * runs (it would relaunch itself without end). Only `--allow-self-spawn` runs them: DANGEROUS, can
 * exhaust the machine's processes; never use it on a shared host. A compiled test is also run in its own
 * process group and killed as a fork bomb past 40 copies of itself (`node-compat/guarded-run.ts`).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { BOMB_LIMIT, runGuarded, type Exec } from "./guarded-run.ts";
import { formatModuleTable, isSelfSpawn, loadOutOfScope, percent, type ModuleCounts } from "./out-of-scope.ts";

const ROOT = resolve(import.meta.dir, "../..");
const UPSTREAM = join(ROOT, ".cache/node-compat/node/test/parallel");
const PORTED = join(ROOT, "tests/node/parallel");
const OUTPUT = join(ROOT, "out/node-compat/ported");
const OUT_OF_SCOPE = loadOutOfScope(ROOT);
const LOADER = join(ROOT, "scripts/node-compat/register-native.mjs");
const COMMON = join(ROOT, "tests/node/common");
const NODE_CACHE = join(ROOT, ".cache/node-compat/node-verdicts.json");

interface ModuleSpec {
  name: string;
  matches(file: string): boolean;
}
const MODULES: ModuleSpec[] = [
  { name: "http", matches: (file) => file.startsWith("test-http-") },
  { name: "https", matches: (file) => file.startsWith("test-https-") },
  { name: "http2", matches: (file) => file.startsWith("test-http2-") },
  { name: "net", matches: (file) => file.startsWith("test-net-") },
  { name: "tls", matches: (file) => file.startsWith("test-tls-") },
  { name: "dns", matches: (file) => file.startsWith("test-dns-") },
];

function flag(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

interface Outcome {
  test: string;
  module: string;
  node: boolean;
  nodeDetail: string;
  compiled: boolean;
  ntsc: boolean;
  ntscDetail: string;
  /** The port is marked `// Out of reach:` (Node internals with no public API, see port.ts). */
  outOfReach: boolean;
}

function tail(text: string): string {
  return text.trim().split("\n").slice(-4).join(" | ").slice(0, 400);
}

function exec(cmd: string, argv: string[], timeoutMs: number, env?: Record<string, string>, watchBinary?: string): Promise<Exec> {
  return runGuarded(cmd, argv, { cwd: ROOT, timeoutMs, ...(env ? { env } : {}), ...(watchBinary ? { watchBinary } : {}) });
}

// What a port's Node verdict depends on besides the test itself.
const sharedInputs = createHash("sha256");
for (const file of [LOADER, join(ROOT, "scripts/node-compat/native-loader.mjs"), ...readdirSync(COMMON).sort().map((name) => join(COMMON, name))]) {
  if (file.endsWith(".ts") || file.endsWith(".mjs")) sharedInputs.update(readFileSync(file));
}
// Only the type-stripping notice is silenced: `--no-warnings` would also hide the warnings a
// test reads from a child's stderr (test-http-debug).
const NODE_OPTIONS = `--import=${LOADER} --experimental-strip-types --disable-warning=ExperimentalWarning`;
sharedInputs.update(process.version);
sharedInputs.update(NODE_OPTIONS);
const sharedHash = sharedInputs.digest("hex");
const useNodeCache = !process.argv.includes("--no-node-cache");
const nodeVerdicts: Record<string, { node: boolean; nodeDetail: string }> =
  useNodeCache && existsSync(NODE_CACHE) ? JSON.parse(readFileSync(NODE_CACHE, "utf8")) : {};

/** The `// Flags:` line of a test (Node's test runner passes them to node). */
function testFlags(file: string): string[] {
  return /^\/\/ Flags:(.*)$/m.exec(readFileSync(file, "utf8"))?.[1]?.trim().split(/\s+/).filter((flag) => flag.length > 0) ?? [];
}

async function nodeVerdict(file: string, slot: number): Promise<{ node: boolean; nodeDetail: string }> {
  const key = createHash("sha256").update(sharedHash).update(readFileSync(file)).digest("hex");
  const cached = nodeVerdicts[key];
  if (cached) return cached;
  // Through NODE_OPTIONS, so a child the test spawns (`spawn(process.execPath, [__filename])`)
  // also resolves the native:* modules.
  // The `// Flags:` of the test go to Node, as Node's own test runner passes them.
  const node = await exec("node", [...testFlags(file), file], 60_000, { NODE_OPTIONS, TEST_SERIAL_ID: String(slot) });
  const verdict = { node: node.status === 0, nodeDetail: node.status === 0 ? "" : tail(node.output) };
  // Only a pass is cached: a Node failure may be a timing flake worth rerunning.
  if (verdict.node) nodeVerdicts[key] = verdict;
  return verdict;
}

// `slot` is the worker running the test: its TEST_SERIAL_ID gives it its own common tmpdir
// (tests/node/.tmp.<slot>), as Node's runner does for parallel jobs.
async function runOne(file: string, module: string, slot: number): Promise<Outcome> {
  const test = basename(file, ".ts");
  const outcome: Outcome = {
    test, module,
    ...(await nodeVerdict(file, slot)),
    compiled: false, ntsc: false, ntscDetail: "",
    outOfReach: /^\/\/ Out of reach:/m.test(readFileSync(file, "utf8")),
  };
  const binary = join(OUTPUT, test);
  const compile = await exec("bun", ["run", "cli.ts", "compile", file, "-o", binary], 300_000);
  if (compile.status !== 0) {
    outcome.ntscDetail = tail(compile.output).replace(/^.*\[compile\]/, "[compile]");
    return outcome;
  }
  outcome.compiled = true;
  // The binary reads the Node options its runtime knows from NODE_OPTIONS, as node does.
  const run = await exec(binary, [], 60_000, { TEST_SERIAL_ID: String(slot), NODE_OPTIONS: testFlags(file).join(" ") }, binary);
  outcome.ntsc = run.status === 0 && run.forkBomb === undefined && !run.output.includes("[runtime] uncaught");
  if (run.forkBomb !== undefined) outcome.ntscDetail = `fork-bomb: ${run.forkBomb} processos de ${binary} (limite ${BOMB_LIMIT}); processos mortos e binário apagado`;
  else if (!outcome.ntsc) outcome.ntscDetail = `exit=${run.status} signal=${run.signal} ` + tail(run.output);
  return outcome;
}

mkdirSync(OUTPUT, { recursive: true });
const onlyModule = flag("module");
const filters = (flag("filter") ?? "").split(",").filter((part) => part.length > 0);
const failingOnly = process.argv.includes("--failing");
const subset = filters.length > 0 || failingOnly;
const lastFull = join(OUTPUT, "report.json");
const passedBefore = new Set<string>();
if (failingOnly) {
  if (!existsSync(lastFull)) throw new Error("--failing needs a full report at " + lastFull);
  const previous = JSON.parse(readFileSync(lastFull, "utf8")) as { outcomes: Outcome[] };
  for (const outcome of previous.outcomes) if (outcome.node && outcome.ntsc) passedBefore.add(outcome.test + ".ts");
}
const upstream = existsSync(UPSTREAM) ? readdirSync(UPSTREAM).filter((file) => /\.(js|mjs)$/.test(file)) : [];
const ported = existsSync(PORTED) ? readdirSync(PORTED).filter((file) => file.endsWith(".ts")).sort() : [];
const jobs = Number(flag("jobs") ?? "6");
const runOutOfScope = process.argv.includes("--include-out-of-scope");
// DANGEROUS: runs tests that relaunch process.execPath, which is the test itself (fork bomb, KNOWN_ISSUES §263).
const allowSelfSpawn = process.argv.includes("--allow-self-spawn");
const selectedAll = ported
  .map((file) => ({ file, module: MODULES.find((spec) => spec.matches(file))?.name ?? "other" }))
  .filter((entry) => (!onlyModule || entry.module === onlyModule) &&
    (filters.length === 0 || filters.some((part) => entry.file.includes(part))) &&
    !passedBefore.has(entry.file));
const skippedOutOfScope = runOutOfScope ? [] : selectedAll.filter((entry) => {
  const listed = OUT_OF_SCOPE[basename(entry.file, ".ts")];
  if (!listed) return false;
  return isSelfSpawn(listed) ? !allowSelfSpawn : !runOutOfScope;
});
for (const entry of skippedOutOfScope) {
  const test = basename(entry.file, ".ts");
  console.log(`skip (out of scope: ${OUT_OF_SCOPE[test]!.reason}) ${test}  ${OUT_OF_SCOPE[test]!.detail}`);
}
const selected = selectedAll.filter((entry) => !skippedOutOfScope.includes(entry));
const outcomes: Outcome[] = [];
let next = 0;
async function worker(slot: number): Promise<void> {
  while (next < selected.length) {
    const entry = selected[next++]!;
    const outcome = await runOne(join(PORTED, entry.file), entry.module, slot);
    outcomes.push(outcome);
    const mark = (ok: boolean): string => (ok ? "ok " : "-- ");
    console.log(`node ${mark(outcome.node)} ntsc ${mark(outcome.ntsc)} ${outcome.test}${outcome.ntsc ? "" : "  " + outcome.ntscDetail}`);
    if (!outcome.node) console.log(`   (port fails in Node: ${outcome.nodeDetail})`);
  }
}
await Promise.all(Array.from({ length: Math.max(1, jobs) }, (_, slot) => worker(slot)));
outcomes.sort((a, b) => a.test.localeCompare(b.test));

console.log("");
console.log("module  upstream  ported  node-ok  ntsc-ok  ntsc % of upstream");
const summary = MODULES.map((spec) => {
  const total = upstream.filter((file) => spec.matches(file)).length;
  const rows = outcomes.filter((outcome) => outcome.module === spec.name);
  const ntscOk = rows.filter((outcome) => outcome.node && outcome.ntsc).length;
  const outOfScope = Object.keys(OUT_OF_SCOPE).filter((test) => spec.matches(test + ".ts")).length;
  // A test outside the goal that ran (`--include-out-of-scope`) is not a pass inside the goal.
  const ntscOkInScope = rows.filter((outcome) => outcome.node && outcome.ntsc && !(outcome.test in OUT_OF_SCOPE)).length;
  const row = {
    module: spec.name,
    upstream: total,
    ported: rows.length,
    nodeOk: rows.filter((outcome) => outcome.node).length,
    ntscOk,
    percent: percent(ntscOk, total),
    outOfScope,
    inScope: total - outOfScope,
    ntscOkInScope,
    percentInScope: percent(ntscOkInScope, total - outOfScope),
    outOfReach: rows.filter((outcome) => outcome.outOfReach).length,
  };
  console.log(`${row.module.padEnd(7)} ${String(row.upstream).padStart(8)}  ${String(row.ported).padStart(6)}  ${String(row.nodeOk).padStart(7)}  ${String(row.ntscOk).padStart(7)}  ${row.percent}%`);
  return row;
});
console.log("");
console.log("goal: out-of-scope list tests/node/out-of-scope.json (not executed unless --include-out-of-scope)");
const tableRows = summary.map((row) => ({ module: row.module, counts: { total: row.upstream, outOfScope: row.outOfScope, inScope: row.inScope, passing: row.ntscOkInScope } satisfies ModuleCounts }));
for (const line of formatModuleTable(tableRows, "ntsc-ok")) console.log(line);
const unreachable = outcomes.filter((outcome) => outcome.outOfReach).map((outcome) => outcome.test);
if (unreachable.length > 0) console.log(`\nout of reach (Node internals, no public API): ${unreachable.length}: ${unreachable.join(", ")}`);
// Failure causes, most frequent first: the first message without paths and positions.
const causes = new Map<string, string[]>();
for (const outcome of outcomes) {
  if (outcome.ntsc || !outcome.node) continue;
  const first = outcome.ntscDetail.split(" | ")[0] ?? "";
  const key = first
    .replace(/\/[^\s:()]+\.(ts|tsx|js|mjs)(:\d+:\d+)?/g, "<file>")
    .replace(/\(\s*<file>\s*\)/g, "")
    .replace(/\d{2,}/g, "N")
    .slice(0, 160);
  causes.set(key, [...(causes.get(key) ?? []), outcome.test]);
}
const ranked = [...causes.entries()].sort((a, b) => b[1].length - a[1].length);
console.log("");
console.log("failure causes (ntsc, ports valid in Node):");
for (const [key, tests] of ranked.slice(0, Number(flag("causes") ?? "25"))) {
  console.log(`${String(tests.length).padStart(4)}  ${key}`);
}
writeFileSync(join(OUTPUT, subset ? "report-subset.json" : "report.json"), JSON.stringify({ summary, causes: Object.fromEntries(ranked), outcomes }, null, 2) + "\n");
if (useNodeCache) {
  mkdirSync(join(ROOT, ".cache/node-compat"), { recursive: true });
  writeFileSync(NODE_CACHE, JSON.stringify(nodeVerdicts) + "\n");
}
