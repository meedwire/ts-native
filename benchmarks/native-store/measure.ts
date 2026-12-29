#!/usr/bin/env bun
// What `native-store` weighs in a program and what each operation costs: `bun benchmarks/native-store/measure.ts`. Prints the tables of README.md.
// `ZUSTAND=<folder of zustand 5>` also runs the same operations with the original, in Node.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../.."), PROGRAMS = resolve(import.meta.dir, "programs"), out = scratchFolder("native-store-bench");
mkdirSync(out, { recursive: true });
function run(argv: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(argv, { cwd: ROOT });
  if (exitCode !== 0) throw new Error(`${argv.join(" ")}\n${stdout}${stderr}`);
  return stdout.toString();
}
const compile = (file: string): string => { const to = resolve(out, basename(file, ".ts")); run(["bun", "cli.ts", "compile", file, "-o", to, "-O2"]); return to; };

try {
  console.log("| Programa | Binário | Símbolos de `persist` |\n| --- | ---: | ---: |");
  for (const file of readdirSync(PROGRAMS).sort()) {
    const to = compile(resolve(PROGRAMS, file)), names = run(["nm", to]).split("\n").filter((line) => /persist|hydrat/i.test(line)).length;
    console.log(`| \`${basename(file, ".ts")}\` | ${Math.round(statSync(to).size / 1000)} KB | ${names} |`);
  }
  const cost = resolve(import.meta.dir, "cost.ts"), original = process.env.ZUSTAND;
  console.log(`\n${run([compile(cost)])}`);
  if (original !== undefined) {
    const from = (path: string): string => JSON.stringify(join(original, "esm", path)), file = resolve(out, "original.ts");
    // `console`, `performance` and `process` are globals there.
    writeFileSync(file, readFileSync(cost, "utf8").replaceAll(/^import .* from "native:.*\n/gm, "").replace('"@meedwire/native-store/middleware"', from("middleware.mjs"))
      .replace('"@meedwire/native-store/shallow"', from("shallow.mjs")).replace('"@meedwire/native-store"', from("vanilla.mjs")));
    console.log(`zustand, in Node ${run(["node", "--version"])}${run(["node", "--no-warnings", "--experimental-strip-types", file])}`);
  }
} finally { removeScratch(out); }
