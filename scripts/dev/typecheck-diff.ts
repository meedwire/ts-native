#!/usr/bin/env bun
/**
 * Type-checks the compiler's import graph (packages/ts-native-compiler/src/index.ts) and
 * prints only the errors that are not in the baseline (the root tsconfig run
 * crashes inside TypeScript; this one does not). Messages are compared without
 * line numbers, as a multiset.
 *
 *   bun run scripts/dev/typecheck-diff.ts            # new errors vs baseline
 *   bun run scripts/dev/typecheck-diff.ts --update   # current errors become the baseline
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const BASELINE = join(ROOT, "scripts/dev/typecheck-baseline.txt");
const result = spawnSync("bunx", [
  "tsc", "--noEmit", "--ignoreConfig", "--strict", "--skipLibCheck", "--target", "esnext", "--module", "preserve",
  "--moduleResolution", "bundler", "--allowImportingTsExtensions", "--lib", "esnext", "--types", "bun",
  "packages/ts-native-compiler/src/index.ts",
], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
const errors = (result.stdout + result.stderr).split("\n")
  .filter((line) => line.includes("error TS"))
  .map((line) => line.replace(/\(\d+,\d+\)/, ""))
  .sort();
if (process.argv.includes("--update")) {
  mkdirSync(join(ROOT, "scripts/dev"), { recursive: true });
  writeFileSync(BASELINE, errors.join("\n") + "\n");
  console.log(`baseline: ${errors.length} errors`);
  process.exit(0);
}
const baseline = existsSync(BASELINE) ? readFileSync(BASELINE, "utf8").split("\n").filter((line) => line.length > 0) : [];
const remaining = new Map<string, number>();
for (const line of baseline) remaining.set(line, (remaining.get(line) ?? 0) + 1);
const fresh: string[] = [];
for (const line of errors) {
  const count = remaining.get(line) ?? 0;
  if (count > 0) remaining.set(line, count - 1);
  else fresh.push(line);
}
console.log(`typecheck: ${errors.length} errors (${baseline.length} in baseline), ${fresh.length} new`);
for (const line of fresh) console.log("  NEW " + line);
process.exit(fresh.length > 0 ? 1 : 0);
