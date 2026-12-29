#!/usr/bin/env bun
// `bun run check:budget [-- --ui] [--write]`: what a change costs to a program that does not use it. Compiles `benchmarks/budget/programs`
// (work) and `benchmarks/binary-size/programs` (what an import brings) in -O2 and compares with `benchmarks/budget/baseline.json`:
//   size           bytes of the sections of the binary: the file is rounded to pages of 16 KB, and 800 bytes more of code can show as +20% or as nothing
//   instructions   retired by the process, not time: about the same number on a busy machine. Only of `work/`: starting a process is 10 million,
//                  5% apart between two runs, and a program of `size/` does little else
//   memory         the peak footprint, the smallest of the runs
// `--ui` adds the scenes of `test:ui-native`, minutes to compile. `--write` keeps what was measured: only with the reason in the commit.
import { mkdirSync, readdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../.."), BASELINE = resolve(ROOT, "benchmarks/budget/baseline.json"), RUNS = 15, AT_ONCE = 2;
const LIMITS = { size: 0.005, instructions: 0.02, memory: 0.08 } as const;
// These wait for the network or for a thread: only the size says something.
const ONLY_SIZE = new Set(["size/fetch", "size/fs", "size/http-server", "size/threads", "size/timers"]);
type Measure = keyof typeof LIMITS;
type Cost = Partial<Record<Measure, number>>;
const MEASURES: readonly Measure[] = ["size", "instructions", "memory"];

if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error("the baseline is of a Mac arm64");
const write = process.argv.includes("--write"), out = scratchFolder("budget");
mkdirSync(out, { recursive: true });

function programs(folder: string, kind: string): [string, string][] {
  return readdirSync(resolve(ROOT, folder)).filter((file) => file.endsWith(".ts")).sort()
    .map((file) => [`${kind}/${basename(file, ".ts").replace(/^\d+-/, "")}`, resolve(ROOT, folder, file)]);
}
function sizeOf(file: string): number {
  const text = Bun.spawnSync(["size", "-m", file]).stdout.toString();
  return [...text.matchAll(/^\tSection \S+ (\d+)(.*)$/gm)].filter((one) => !one[2]!.includes("zerofill")).reduce((sum, one) => sum + Number(one[1]), 0);
}
async function cost(name: string, source: string): Promise<Cost> {
  const file = resolve(out, name.replace("/", "-"));
  const child = Bun.spawn(["bun", "cli.ts", "compile", source, "-o", file, "-O2"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(`${name} does not compile\n${stdout}${stderr}`);
  const size = sizeOf(file);
  if (size === 0) throw new Error(`${name}: no sections`);
  if (ONLY_SIZE.has(name)) return { size };
  let instructions = Infinity, memory = Infinity;
  for (let i = 0; i < RUNS; i++) {
    const { exitCode, stderr } = Bun.spawnSync(["/usr/bin/time", "-l", file]), text = stderr.toString();
    if (exitCode !== 0) throw new Error(`${name} ended with ${exitCode}\n${text}`);
    instructions = Math.min(instructions, Number(/(\d+)\s+instructions retired/.exec(text)?.[1]));
    memory = Math.min(memory, Number(/(\d+)\s+peak memory footprint/.exec(text)?.[1]));
  }
  return name.startsWith("size/") ? { size, memory } : { size, instructions, memory };
}

let over = 0;
try {
  const waiting = [...programs("benchmarks/budget/programs", "work"), ...programs("benchmarks/binary-size/programs", "size")];
  if (process.argv.includes("--ui")) waiting.unshift(["work/ui", resolve(ROOT, "fixtures/checks/ts-native-ui/ts_native_ui_compiled_like_bun.tsx")]);
  const file = Bun.file(BASELINE), before = (await file.exists() ? await file.json() : {}) as Record<string, Cost>, now: Record<string, Cost> = {};
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) now[next[0]] = await cost(...next);
  }));
  for (const name of Object.keys(now).sort()) {
    const said = MEASURES.flatMap((measure) => {
      const value = now[name]?.[measure], old = before[name]?.[measure];
      if (value === undefined) return [];
      if (old === undefined) { if (!write) over++; return [`${measure} ${value} (no baseline)`]; }
      const change = value / old - 1, bad = !(change <= LIMITS[measure]);
      if (bad) over++;
      return [`${bad ? "OVER " : ""}${measure} ${value} (${change >= 0 ? "+" : ""}${(change * 100).toFixed(2)}%)`];
    });
    console.log(`${name.padEnd(18)} ${said.join("  ")}`);
  }
  if (write) await Bun.write(BASELINE, `${JSON.stringify(Object.fromEntries(Object.entries(process.argv.includes("--ui") ? now : { ...before, ...now }).sort(([a], [b]) => a < b ? -1 : 1)), null, 2)}\n`);
} finally { removeScratch(out); }
console.log(write ? "budget: written" : over === 0 ? "budget: OK" : `budget: ${over} over the limit`);
if (over > 0 && !write) process.exit(1);
