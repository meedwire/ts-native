import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { RUNS } from "./live/test-program.ts";
import { clearBeforePrints, Meter, ProgressView, progressMessage, readProgress, type ProgressState, type Step } from "./progress.ts";

const ERASE = "\r\u001b[K";
function terminal(isTTY: boolean, columns = 80): { out: string[]; isTTY: boolean; columns: number; write: (text: string) => void } {
  const out: string[] = [];
  return { out, isTTY, columns, write: (text) => { out.push(text); } };
}
/** A compilation of which the steps take what `takes` says, against what they took the last time. */
function compiled(last: Partial<Record<Step, number>> | undefined, takes: readonly (readonly [Step, number, number])[]): { states: ProgressState[]; times: Partial<Record<Step, number>> } {
  let now = 0;
  const states: ProgressState[] = [], meter = new Meter((state) => { states.push(state); }, last, () => now);
  for (const [step, time, items] of takes) {
    meter.step(step);
    for (let at = 0; at < items; at += 1) { meter.count(at, items); now += time / items; }
    if (items === 0) now += time;
  }
  return { states, times: meter.end() };
}

test("a terminal has one line, written again, and erased before anything else", () => {
  const screen = terminal(true), view = new ProgressView(screen, "ntsc", false);
  view.show({ step: "emit", percent: 62, done: 1204, total: 5014 }, 41_200);
  view.show({ step: "emit", percent: 62, done: 1204, total: 5014 }, 41_900);
  view.show({ step: "link", percent: 98 }, 72_000);
  const console = { log: (text: unknown) => { screen.out.push(`${String(text)}\n`); }, warn: () => {}, error: () => {} };
  clearBeforePrints(view, console);
  console.log("Built: app");
  view.end(72_400);
  expect(screen.out).toEqual([
    `${ERASE}[ntsc] gerando o código · 62% · 1204 de 5014 funções · 41 s`,
    `${ERASE}[ntsc] ligando · 98% · 1 min 12 s`,
    ERASE, "Built: app\n", "[ntsc] pronto em 1 min 12 s\n",
  ]);
});

test("a line is never wider than the terminal", () => {
  const screen = terminal(true, 20);
  new ProgressView(screen, "ntsc", false).show({ step: "emit", done: 1, total: 2 }, 0);
  expect(screen.out).toEqual([`${ERASE}[ntsc] gerando o có`]);
});

test("without a terminal there is nothing, or a line for each step to who asks", () => {
  const states: ProgressState[] = [{ step: "rules" }, { step: "rules", done: 5, total: 9 }, { step: "emit", percent: 40 }];
  const quiet = terminal(false), asked = terminal(false);
  for (const [out, lines] of [[quiet, false], [asked, true]] as const) {
    const view = new ProgressView(out, "ntsc", lines);
    for (const state of states) { view.show(state, 3000); view.clear(); }
    view.end(4000);
  }
  expect(quiet.out).toEqual([]);
  expect(asked.out).toEqual(["[ntsc] verificando as regras (3 s)\n", "[ntsc] gerando o código (3 s)\n", "[ntsc] pronto em 4 s\n"]);
});

test("the percentage never goes back nor gets to the end before the end", () => {
  // It takes ten times more than the last time, has steps that the last one did not, and what there is to do grows.
  const { states } = compiled({ read: 1000, emit: 3000, link: 1000 }, [["read", 9000, 0], ["rules", 5000, 40], ["emit", 30_000, 50], ["emit", 30_000, 400], ["link", 9000, 0], ["read", 10, 0]]);
  const percents = states.map((state) => state.percent ?? -1);
  expect(percents).toEqual([...percents].sort((a, b) => a - b));
  expect(percents[0]).toBe(0);
  expect(percents.at(-1)).toBe(80);
  expect(Math.max(...compiled({ read: 1 }, [["read", 1000, 100], ["link", 1000, 100]]).states.map((state) => state.percent ?? -1))).toBe(99);
});

test("with no last time there is no percentage, and what each step took is for the next one", () => {
  const { states, times } = compiled(undefined, [["read", 1000, 0], ["emit", 2000, 10], ["link", 500, 0]]);
  expect(states.every((state) => state.percent === undefined)).toBe(true);
  expect(times).toEqual({ read: 1000, emit: 2000, link: 500 });
});

test("a count is told at most ten times in a second", () => {
  expect(compiled({ emit: 1 }, [["emit", 1000, 100_000]]).states.length).toBeLessThanOrEqual(11);
});

test("a message is read back, and what is not one is of somebody else", () => {
  const state: ProgressState = { step: "emit", percent: 62, done: 1204, total: 5014 };
  expect(readProgress(progressMessage(state).trimEnd())).toEqual(state);
  for (const line of ['@live {"kind":"same"}', "Built: app", '@progress {"step":"of a newer one"}']) expect(readProgress(line)).toBeUndefined();
});

const CLI = join(import.meta.dir, "cli.ts");
let folder = "";
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "progress-"));
  writeFileSync(join(folder, "main.ts"), 'import { console } from "native:console";\nconsole.log("hi");\n');
});
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });
function ntsc(args: readonly string[], env: Record<string, string> = {}): { stdout: string; stderr: string } {
  const { stdout, stderr } = spawnSync("bun", [CLI, "compile", join(folder, "main.ts"), "-o", join(folder, "main"), "--no-link", ...args], {
    encoding: "utf8", input: "", env: { ...process.env, TS_NATIVE_CACHE: join(folder, "cache"), NTSC_PROGRESS: "", ...env },
  });
  return { stdout, stderr };
}

test("ntsc in a pipe says what it always said, and the steps only to who asks", () => {
  const built = `Built assembly: ${join(folder, "main")}.s\n`;
  expect(ntsc([])).toEqual({ stdout: built, stderr: "" });
  const { stdout, stderr } = ntsc([], { NTSC_PROGRESS: "lines" }), steps = stderr.trimEnd().split("\n");
  expect(stdout).toBe(built);
  expect(stderr).not.toContain("\r");
  expect(steps.every((line) => line.startsWith("[ntsc] "))).toBe(true);
  expect(new Set(steps).size).toBe(steps.length);
  expect(steps.at(-1)).toMatch(/^\[ntsc\] pronto em /);
}, 60_000);

test.skipIf(!RUNS)("ntsc --live tells the steps while it compiles, and then answers as before", async () => {
  writeFileSync(join(folder, "word.ts"), 'export function word(): string { return "hi"; }\n');
  writeFileSync(join(folder, "live.ts"), 'import { console } from "native:console";\nimport { word } from "./word.ts";\nconsole.log(word());\n');
  const running = spawn("bun", [CLI, "compile", join(folder, "live.ts"), "-o", join(folder, "live"), `--live=${folder}`], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, TS_NATIVE_CACHE: join(folder, "cache") } });
  const steps: Step[] = [], answers: string[] = [];
  let first = 0, ready = 0, said = "";
  running.stderr.on("data", (bytes) => { said += String(bytes); });
  for await (const line of createInterface({ input: running.stdout })) {
    const state = readProgress(line);
    if (state !== undefined) { first ||= performance.now(); if (steps.at(-1) !== state.step) steps.push(state.step); }
    if (!line.startsWith("@live ")) continue;
    answers.push(line);
    ready ||= performance.now();
    if (answers.length === 1) running.stdin.write(`${JSON.stringify({ changed: [join(folder, "word.ts")] })}\n`); else running.stdin.end();
  }
  expect(steps).toEqual(["read", "rules", "types", "runtime", "lower", "transform", "optimize", "plan", "emit", "assemble", "link"]);
  // They came one by one, and not all together when the compiler had time.
  expect(ready - first).toBeGreaterThan(200);
  expect(answers[0]).toMatch(/^@live {"kind":"ready","assembly":"[0-9a-f]{64}","linked":true}$/);
  expect(answers.slice(1)).toEqual(['@live {"kind":"same"}']);
  expect(said).toBe("");
}, 60_000);
