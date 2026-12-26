/**
 * `bun scripts/fuzz/run.ts [from | today] [count] [--threads] [--functions=N] [--at-once=N] [--together=N] [--without=a,b] [--open] [--arch=x86_64] [--corpus]`:
 * random programs, what each prints compiled against what Bun prints, at O0 and at O2 with a collection every few allocations.
 * Half of what a compilation costs is the same for any program, so `--together` of them go in each; when one goes wrong, they are
 * parted until the program alone is known. It stays in `.cache/fuzz`, for `reduce.ts` to make small. `--corpus` adds the programs of
 * `corpus/`, what was found and corrected (`corpus/open/`, not yet, with `--open`); `--without` leaves constructions of `generate.ts` out, so that a known defect hides no other;
 * those of `OPEN` are out by themselves, and `--open` puts them in.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Feature, FEATURES, generate, OPEN } from "./generate.ts";
import { judge, type Level, OUT, shapeOf, type Verdict } from "./oracle.ts";
import { generateThreads } from "./threads.ts";

const numbers = process.argv.slice(2).filter((one) => !one.startsWith("--")).map((one) => one === "today" ? Math.floor(Date.now() / 86_400_000) * 1000 : Number(one));
const text = (name: string): string | undefined => process.argv.find((one) => one.startsWith(`--${name}=`))?.slice(name.length + 3);
const option = (name: string, otherwise: number): number => Number(text(name) ?? otherwise);
const from = numbers[0] ?? 1, count = numbers[1] ?? 20, functions = option("functions", 6), atOnce = option("at-once", 2), together = option("together", 8);
const arch = text("arch"), threads = process.argv.includes("--threads"), levels: readonly Level[] = arch === undefined && process.arch === "arm64" ? ["O0", "O2+gc"] : ["O0", "O2"];
mkdirSync(OUT, { recursive: true });

interface Program { readonly name: string; readonly source: string }
const letter = threads ? "t" : "s", open = process.argv.includes("--open"), CORPUS = resolve(import.meta.dir, "corpus");
const keptIn = (folder: string): Program[] => readdirSync(folder).filter((file) => file.endsWith(".ts")).sort().map((file) => ({ name: file.slice(0, -3), source: readFileSync(resolve(folder, file), "utf8") }));
const kept = process.argv.includes("--corpus") ? [...keptIn(CORPUS), ...(open ? keptIn(resolve(CORPUS, "open")) : [])] : [];
const without = (open ? [] : [...OPEN]).concat((text("without") ?? "").split(",").filter((one) => one !== "").map((one): Feature => {
  const known = FEATURES.find((feature) => feature === one);
  if (known === undefined) throw new Error(`no construction "${one}": ${FEATURES.join(", ")}`);
  return known;
}));
const seeded = Array.from({ length: count }, (_one, index): Program => ({ name: `${letter}${String(from + index)}`, source: threads ? generateThreads(from + index) : generate(from + index, functions, without) }));

const DONE = "export const done: Promise<void> = main()";
const tally = new Map<string, number>(), found = new Map<string, string[]>(), started = performance.now();
const count1 = (what: string): void => { tally.set(what, (tally.get(what) ?? 0) + 1); };
function report(name: string, verdict: Verdict): void {
  count1(verdict.what);
  const shape = shapeOf(verdict);
  found.set(shape, [...(found.get(shape) ?? []), name]);
  console.log(`${verdict.what} ${name} ${verdict.level}: ${verdict.detail.slice(0, 420)}`);
}
/**
 * Each to its file. A program with threads waits for the one before it (`done`): the order between the threads of two programs is not
 * promised, and the lines of both would mix.
 */
function write(programs: readonly Program[]): void {
  programs.forEach(({ name, source }, index) => {
    const before = programs[index - 1];
    const waits = before !== undefined && [before.source, source].every((one) => one.includes(DONE));
    writeFileSync(resolve(OUT, `${name}.ts`), waits ? `import { done as before } from "./${before.name}.ts";\n${source.replace(DONE, "export const done: Promise<void> = before.then(main)")}\n` : `${source}\n`);
  });
}
/** How many of `programs` are wrong. Those that are stay on the disk. */
async function settle(programs: readonly Program[], blind = false): Promise<number> {
  const [first] = programs;
  if (first === undefined) return 0;
  const files = programs.map((one) => resolve(OUT, `${one.name}.ts`)), all = resolve(OUT, `all-${first.name}-${String(programs.length)}.ts`), alone = programs.length === 1;
  write(programs);
  if (!alone) writeFileSync(all, programs.map((one) => `import "./${one.name}.ts";\n`).join(""));
  let verdict = await judge(alone ? files[0] ?? all : all, levels, arch);
  if (verdict.what === "ok") {
    for (const file of [...files, all]) rmSync(file, { force: true });
    for (const _one of programs) count1("ok");
    return 0;
  }
  if (alone) {
    // Whether it is the collection that shows it.
    if (verdict.level === "O2+gc" && (await judge(files[0] ?? all, ["O2"], arch)).what !== "ok") verdict = { ...verdict, level: "O2" };
    report(first.name, verdict);
    return 1;
  }
  const said = /program (\S+)/.exec(verdict.detail)?.[1] ?? /\/([\w-]+)\.ts/.exec(verdict.detail)?.[1], guilty = blind ? [] : programs.filter((one) => one.name === said), half = programs.length >> 1;
  const parts = guilty.length === 1 ? [guilty, programs.filter((one) => one.name !== said)] : [programs.slice(0, half), programs.slice(half)];
  let wrong = 0;
  // Lines of programs that wait mix, and the one named may be right: from then on, by halves.
  for (const part of parts) wrong += await settle(part, blind || (part !== guilty && guilty.length === 1 && wrong === 0));
  // Each is right by itself, and not in the same program: names or places taken for one another between modules.
  if (wrong === 0) {
    write(programs);
    report(`all-${first.name}-${String(programs.length)}`, verdict);
    return 1;
  }
  rmSync(all, { force: true });
  return wrong;
}

const programs = [...kept, ...seeded], batches: Program[][] = [];
for (let at = 0; at < programs.length; at += together) batches.push(programs.slice(at, at + together));
let next = 0;
async function worker(): Promise<void> {
  for (let batch = batches[next++]; batch !== undefined; batch = batches[next++]) await settle(batch);
}
await Promise.all(Array.from({ length: atOnce }, worker));
for (const [shape, names] of found) console.log(`${String(names.length)} × ${shape.slice(0, 200)}: ${names.slice(0, 12).join(" ")}`);
console.log(`fuzz: ${[...tally].map(([what, times]) => `${what} ${String(times)}`).join(", ")} in ${String(Math.round((performance.now() - started) / 1000))} s`);
process.exit([...tally.keys()].some((what) => what !== "ok") ? 1 : 0);
