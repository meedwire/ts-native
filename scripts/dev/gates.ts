#!/usr/bin/env bun
/**
 * Fast gates by area, run in parallel — the ones that caught (or would have
 * caught) regressions of each kind of change, before the full check:
 *
 *   --area=lowering   language fixtures vs Node (4 modes) + lowering unit tests
 *   --area=emitter    language fixtures + x86_64-sensitive network gates
 *   --area=optimizer  language fixtures + optimizer gates
 *   --area=ui         the examples against Chrome, and UI fixtures native against Bun: scripts/check-ui.ts (= bun run check:ui)
 *   --area=all        lowering + emitter + optimizer (not ui: it takes minutes)
 */
import { spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const area = process.argv.find((arg) => arg.startsWith("--area="))?.slice(7) ?? "all";

// Fixtures whose expected output is Node's (checked by fixture-check.ts).
const NODE_FIXTURES = [
  "fixtures/checks/language/closure_lexical_environments.ts",
  "fixtures/checks/language/destructuring.ts",
  "fixtures/checks/language/errors_and_instanceof.ts",
  "fixtures/checks/language/function_rest_spread.ts",
  "fixtures/checks/language/function_this_binding.ts",
  "fixtures/checks/language/logical_assignment_and_conversions.ts",
  "fixtures/checks/language/string_concat_unknown_operand.ts",
  "fixtures/checks/native-array/array_prototype_methods.ts",
  "fixtures/checks/async/async_control_flow.ts",
];
const NETWORK_X86 = [
  "scripts/crypto/check-native-ecdsa-p256.ts",
  // native:http's parser against Node's llhttp, both architectures.
  "scripts/network/check-http-parser.ts",
  "scripts/network/check-http-parser.ts --arch=x86_64",
];
const OPTIMIZER = ["scripts/compiler/check-optimizer-perf.ts", "scripts/compiler/check-optimizer-baseline.ts"];

if (area === "ui") {
  const ui = spawnSync("bun", ["run", "scripts/check-ui.ts"], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  console.log(ui.stdout.split("\n").filter((line) => /^(ui-chrome|check:ui|FAIL|better|  )/.test(line)).join("\n"));
  process.exit(ui.status ?? 1);
}
const jobs: string[][] = [["bun", "run", "scripts/dev/fixture-check.ts", ...NODE_FIXTURES]];
if (area === "lowering" || area === "all") {
  const tests = readdirSync(join(ROOT, "packages/ts-native-compiler/src/parser")).filter((file) => file.endsWith(".test.ts"))
    .map((file) => `./packages/ts-native-compiler/src/parser/${file}`);
  jobs.push(["bun", "test", ...tests]);
}
if (area === "emitter" || area === "all") for (const gate of NETWORK_X86) jobs.push(["bun", "run", ...gate.split(" ")]);
// Timing gates measure wall time: they run alone, after the parallel batch.
const timed: string[][] = area === "optimizer" || area === "all" ? OPTIMIZER.map((gate) => ["bun", "run", gate]) : [];
jobs.push(["bun", "run", "scripts/dev/typecheck-diff.ts"]);

const started = Date.now();
const runJob = (job: string[]) => new Promise<{ job: string; ok: boolean; tail: string }>((done) => {
  const child = spawn(job[0]!, job.slice(1), { cwd: ROOT });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  child.on("close", (status) => done({ job: job.slice(2).join(" ").slice(0, 90), ok: status === 0, tail: output.trim().split("\n").slice(-6).join("\n") }));
});
const results = await Promise.all(jobs.map(runJob));
for (const job of timed) results.push(await runJob(job));
for (const result of results) {
  console.log(`${result.ok ? "PASS" : "FAIL"} ${result.job}`);
  if (!result.ok) console.log(result.tail.split("\n").map((line) => "     " + line).join("\n"));
}
console.log(`gates: ${results.filter((result) => result.ok).length}/${results.length} in ${Math.round((Date.now() - started) / 1000)}s`);
process.exit(results.every((result) => result.ok) ? 0 : 1);
