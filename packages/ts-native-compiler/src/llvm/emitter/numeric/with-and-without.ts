/**
 * Compiles one program with the lanes of this directory and without them, for the tests that compare both.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 */
import { expect } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { scratchFolder } from "../../../pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../../../../../..");
export const HOST_ARM64 = process.platform === "darwin" && process.arch === "arm64";

export interface Built { readonly assembly: string; readonly output: string }

/** `modules`: other files next to the program, by name without extension. */
export function build(source: string, env: Record<string, string>, modules: Record<string, string> = {}, arch: "arm64" | "x86_64" = "arm64"): Built {
  const dir = scratchFolder("numeric-lane");
  try {
    const entry = join(dir, "case.ts"), out = join(dir, "case.bin");
    writeFileSync(entry, source);
    for (const [name, text] of Object.entries(modules)) writeFileSync(join(dir, `${name}.ts`), text);
    const compiled = Bun.spawnSync(["bun", "run", "cli.ts", "compile", entry, "-o", out, `--arch=${arch}`], { cwd: ROOT, env: { ...process.env, ...env } });
    if (compiled.exitCode !== 0) throw new Error(compiled.stderr.toString() + compiled.stdout.toString());
    const run = Bun.spawnSync([out], { env: { ...process.env, ...env } });
    return { assembly: readFileSync(`${out}.s`, "utf8"), output: `${run.stdout.toString()}exit ${run.exitCode}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Instructions of one function, without labels and directives. */
export function instructions(assembly: string, symbol: string): string[] {
  const lines = assembly.split("\n").map((line) => line.trim()), start = lines.indexOf(`${symbol}:`);
  if (start < 0) return [];
  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^_[\w.$]+:$/.test(line)) break;
    if (line !== "" && !line.endsWith(":") && !line.startsWith(".")) body.push(line);
  }
  return body;
}

/** The assembly is the one of ARM64; the output is the same without the lanes and on x86-64. */
export function sameWithAndWithout(source: string, modules: Record<string, string> = {}): Built {
  const off = build(source, { NTSC_NUM_LANE: "0" }, modules), on = build(source, { NTSC_NUM_LANE: "1" }, modules);
  expect(on.output).toBe(off.output);
  expect(on.output.endsWith("exit 0")).toBe(true);
  // The other processor, translated by the system.
  expect(build(source, { NTSC_NUM_LANE: "1" }, modules, "x86_64").output).toBe(off.output);
  return on;
}
