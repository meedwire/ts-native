#!/usr/bin/env bun
/**
 * The tests that sit beside the code and are of no other command: the compiler, the assembler, WebGPU, the libraries, the kit and the scripts.
 *
 *   bun run test                       all of them
 *   bun run test parser webgpu/wgsl    the files whose path has one of these words
 *
 * A new `*.test.ts` enters by itself. Which command runs which test: `scripts/lib/test-files.ts`.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { commandOf, repositoryFiles, testFiles } from "./lib/test-files.ts";

const ROOT = resolve(import.meta.dir, ".."), words = process.argv.slice(2);
const files = testFiles(repositoryFiles()).filter((file) => commandOf(file) === "test" && (words.length === 0 || words.some((word) => file.includes(word))));
if (files.length === 0) throw new Error(`no test of this command has ${words.join(" or ")} in its path`);
console.log(`${files.length} files`);
// Those of the UI, of the updates, of the queries, of the pictures and of the work in the background read code that imports `native:*`: in Bun only the preload of `test:ui` has it. Most of the others compile a program.
const ui = files.filter((file) => /^(packages\/(ts-native-ui|native-updates|native-query|native-background|native-image)|scripts\/lib\/app-font-cases)/.test(file)), rest = files.filter((file) => !ui.includes(file));
let failed = 0;
for (const [group, preload] of [[rest, []], [ui, ["--preload", "./scripts/dev/bun-engine-preload.ts"]]] as const) {
  if (group.length === 0) continue;
  // In 3 processes, and with a limit that does not measure the load of the machine.
  const { status } = spawnSync("bun", ["test", "--parallel=3", "--timeout", "180000", ...preload, ...group.map((file) => `./${file}`)], { cwd: ROOT, stdio: "inherit" });
  if (status !== 0) failed += 1;
}
process.exit(failed === 0 ? 0 : 1);
