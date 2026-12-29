#!/usr/bin/env bun
// The time of each API against Node: `bun benchmarks/js-apis/measure.ts [part of a program's name]`. Compiles programs/ in -O2, one at a time, and prints
// the tables of ACHADOS.md: nanoseconds per call, the best of seven rounds. The load of the machine goes with them: above 4 the numbers are only an order.
import { mkdirSync, readdirSync } from "node:fs";
import { loadavg } from "node:os";
import { basename, resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../.."), PROGRAMS = resolve(import.meta.dir, "programs"), out = scratchFolder("js-apis");
mkdirSync(out, { recursive: true });

function run(argv: string[]): string {
  const { stdout, stderr, exitCode } = Bun.spawnSync(argv, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  if (exitCode !== 0) throw new Error(`${argv.join(" ")}\n${stdout.toString()}${stderr.toString()}`);
  return stdout.toString();
}

try {
  for (const file of readdirSync(PROGRAMS).filter((name) => name.includes(process.argv[2] ?? "")).sort()) {
    const source = resolve(PROGRAMS, file), program = resolve(out, basename(file, ".ts"));
    run(["bun", "cli.ts", "compile", source, "-o", program, "-O2"]);
    const load = loadavg()[0] ?? 0, ours = run([program]).trim().split("\n");
    const node = run(["node", "--experimental-transform-types", "--no-warnings", "--import", "./scripts/node-compat/register-native.mjs", source]).trim().split("\n");
    console.log(`\n| ${basename(file, ".ts")} (carga ${load.toFixed(1)}) | ts-native | Node |\n| --- | ---: | ---: |`);
    ours.forEach((line, at) => {
      const [name, time] = line.split("\t");
      if (time !== undefined) console.log(`| ${name} | ${time} | ${node[at]?.split("\t")[1] ?? "?"} |`);
    });
  }
} finally { removeScratch(out); }
