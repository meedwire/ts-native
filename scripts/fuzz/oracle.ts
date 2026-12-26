/** One program, what it prints compiled against what Bun prints: the judge of `run.ts` and `reduce.ts`. */
import { rmSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "../.."), OUT = resolve(ROOT, ".cache/fuzz");

/** `O2+gc`: O2, with a collection every 997 allocations (`NTSC_GC_STRESS`, arm64), whatever the size of the heap; every 101 took minutes in programs that allocate much. */
export type Level = "O0" | "O2" | "O2+gc";
/** In capitals, what is wrong. `skipped` (Bun stopped) and `untyped` (refused before it compiled) are programs that say nothing. */
export interface Verdict { readonly what: "ok" | "skipped" | "untyped" | "TIMEOUT" | "COMPILER" | "CRASH" | "DIFFERENT"; readonly level: Level | "Bun"; readonly detail: string }

interface Ran { readonly code: number; readonly late: boolean; readonly out: string; readonly seconds: number }
async function run(command: readonly string[], seconds: number, env: Record<string, string> = {}): Promise<Ran> {
  // The compiler also checks, function by function, that every register it gave has the value that is read from it.
  const child = Bun.spawn([...command], { cwd: ROOT, stdout: "pipe", stderr: "pipe", env: { ...process.env, NTSC_ASM_ALLOC_CHECK: "1", ...env } });
  const started = performance.now();
  let late = false;
  // `setTimeout` goes on while the machine sleeps, and `performance.now` does not: a night with the lid closed is not a slow program.
  const look = (): void => {
    const left = seconds * 1000 - (performance.now() - started);
    if (left > 0) timer = setTimeout(look, left);
    else { late = true; child.kill(9); }
  };
  let timer = setTimeout(look, seconds * 1000);
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  clearTimeout(timer);
  return { code, late, out: code === 0 ? out : `${out}\n${err}`, seconds: (performance.now() - started) / 1000 };
}

function firstDifference(wanted: string, got: string): string {
  const a = wanted.split("\n"), b = got.split("\n"), line = a.findIndex((one, index) => one !== b[index]), at = line < 0 ? a.length : line;
  // The program of a batch it happens in: the last one that said its name.
  const said = a.slice(0, at + 1).findLast((one) => one.startsWith("program ")) ?? "";
  return `${said} line ${String(at + 1)}: ${(a[at] ?? "").slice(0, 160)}  <>  ${(b[at] ?? "").slice(0, 160)}`;
}

async function once(file: string, levels: readonly Level[], arch: string | undefined, patience: number): Promise<Verdict> {
  const wanted = await run(["bun", "--preload", "./scripts/fuzz/bun.ts", file], 60 * patience);
  if (wanted.code !== 0) return { what: wanted.late ? "TIMEOUT" : "skipped", level: "Bun", detail: wanted.out.split("\n").find((one) => one.includes("rror")) ?? "Bun stopped" };
  // A program that allocates without rest takes Bun 8 s, and up to 40 times that with the forced collections: slow is not stuck.
  const limit = Math.max(60, wanted.seconds * 40) * patience;
  for (const level of levels) {
    const program = file.replace(/\.ts$/, `.${level}`), stress = level === "O2+gc" ? { NTSC_GC_STRESS: "997" } : undefined;
    const built = await run(["bun", "run", "cli.ts", "compile", file, `-${level.slice(0, 2)}`, ...(arch === undefined ? [] : [`--arch=${arch}`]), "-o", program], 300 * patience, stress);
    const got = built.code === 0 ? await run([program], limit) : undefined;
    for (const left of [program, `${program}.s`]) rmSync(left, { force: true });
    if (got === undefined) {
      const lines = built.out.split("\n").filter((one) => /\[|rror/.test(one)), typed = lines.find((one) => /\[(ts|strict)\]/.test(one));
      return { what: built.late ? "TIMEOUT" : typed === undefined ? "COMPILER" : "untyped", level, detail: (typed ?? lines[0] ?? built.out).replaceAll(ROOT, "") };
    }
    if (got.late || got.code !== 0) {
      const lines = got.out.trim().split("\n"), said = lines.findLast((one) => one.startsWith("program ")) ?? "";
      return { what: got.late ? "TIMEOUT" : "CRASH", level, detail: `${said} exit ${String(got.code)} after ${lines.at(-1) ?? ""}` };
    }
    if (got.out !== wanted.out) return { what: "DIFFERENT", level, detail: firstDifference(wanted.out, got.out) };
  }
  return { what: "ok", level: "Bun", detail: "" };
}

/** The first of `levels` at which the program does not do what Bun does. `x86_64` on an ARM Mac runs under Rosetta. */
export async function judge(file: string, levels: readonly Level[], arch?: string): Promise<Verdict> {
  const verdict = await once(file, levels, arch, 1);
  // A busy machine is not a defect: only what takes four times as long too is one.
  return verdict.what === "TIMEOUT" ? once(file, levels, arch, 4) : verdict;
}

/** What two findings of the same defect have in common: the message without its names, places and numbers. */
export function shapeOf({ what, level, detail }: Verdict): string {
  if (what === "DIFFERENT") return `${what} ${level}`;
  const text = what === "CRASH" ? detail.replace(/ after .*/s, "").replace(/^program \S+ /, "").trim() : detail.replace(/\S*\/\S+/g, "F").replace(/[`'"][^`'"]*[`'"]/g, "N").replace(/\b[a-zA-Z]*\d+\w*/g, "0");
  return `${what} ${level} ${text}`;
}
