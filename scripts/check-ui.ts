#!/usr/bin/env bun
// `bun run check:ui [-- <part of a fixture id>] [--all]`: what `test:ui` cannot see, at the end of a milestone.
//   examples every test of `examples/` in Bun (`test:ui` has the quick ones)
//   the tests of the GPU that compile a program (`*.native.test.ts`)
//   chrome   every screen of the examples against Chrome (scripts/ui-chrome.ts)
//   native   the CSS ruler and the UI fixtures of the matrix compiled: what they print has to be what the matrix asks for and, line by
//            line, what Bun prints. Without `--all` nor a part of an id: the ruler and 6 fixtures, others each day.
// A fixture is compiled again only when a source of the compiler or of the engine, or a file it imports, changed.
// `bun run test:ui-native` is this with one fixture: the scenes of `ts_native_ui_compiled_like_bun`, for every day.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { loadNativeOnly, loadUiFixtures, runUiFixture, type UiFixture } from "./dev/bun-ui-harness.ts";
import { keep, kept, removeScratch, scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { sourceStamp } from "./lib/build-cache.ts";
import { compileCommand } from "./lib/compile-cmd.ts";

const ROOT = resolve(import.meta.dir, ".."), RULER = "ts_native_ui_css_conformance_scoreboard", AT_ONCE = 3, SOME = 6;
const SOURCES = ["cli.ts", "packages/ts-native-ui*", "packages/ts-native-compiler", "packages/ts-native-asm", "packages/ts-native-types", "packages/ts-native-module-kit", "packages/native-webgpu", ":(exclude)*.test.ts", ":(exclude)*.test.tsx", ":(exclude)*.md"];
const args = process.argv.slice(2).filter((arg) => arg !== "--"), all = args.includes("--all"), part = args.find((arg) => !arg.startsWith("--")) ?? "";

interface Done { status: number; out: string; error: string }
// Every screen in Chrome took 16 minutes on a busy machine.
const MINUTE = 60_000, STAGE = 30 * MINUTE;
function run(command: string, params: string[], limit = 15 * MINUTE): Promise<Done> {
  return new Promise((done) => {
    const child = spawn(command, params, { cwd: ROOT, timeout: limit });
    let out = "", error = "";
    child.stdout.on("data", (part: Buffer) => { out += part.toString(); });
    child.stderr.on("data", (part: Buffer) => { error += part.toString(); });
    child.on("close", (status) => {
      if (child.killed) error += `\nerror: stopped at the limit of ${limit / MINUTE} min, what is above is not all of it: ${[command, ...params].join(" ").slice(0, 200)}\n`;
      done({ status: child.killed ? 1 : status ?? 1, out, error });
    });
  });
}

const fixtures = await loadUiFixtures(), apart = new Set((await loadNativeOnly()).map((entry) => entry.id));
function chosen(): UiFixture[] {
  if (part !== "") return fixtures.filter((fixture) => fixture.id.includes(part));
  if (all) return fixtures;
  const first = (Math.floor(Date.now() / 86_400_000) * SOME) % fixtures.length;
  return fixtures.filter((fixture, i) => fixture.id === RULER || (i - first + fixtures.length) % fixtures.length < SOME);
}

// The fixture and what it imports by path, out of `packages/`: each of these is part of its program.
function filesOf(file: string, seen = new Set<string>()): Set<string> {
  const known = relative(ROOT, file);
  if (seen.has(known) || known.startsWith("packages/")) return seen;
  seen.add(known);
  for (const [, from = ""] of readFileSync(file, "utf8").matchAll(/^(?:import|export|\} from)\b[^\n]*?"(\.[^"]+)";?$/gm)) {
    const path = resolve(dirname(file), from), found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => `${path}${end}`).find((one) => /\.\w+$/.test(one) && existsSync(one));
    if (found !== undefined) filesOf(found, seen);
  }
  return seen;
}

// What is wrong with a fixture, "" when nothing is.
async function check(fixture: UiFixture): Promise<string> {
  const [command = "bun", ...params] = compileCommand(), stamp = sourceStamp(ROOT, [...SOURCES, ...filesOf(resolve(ROOT, fixture.fixture))], [Bun.version, process.arch]);
  const bin = kept("check-ui", `${fixture.id}-${stamp}`);
  if (!existsSync(bin)) {
    const place = scratchFolder("check-ui"), made = resolve(place, "program"), built = await run(command, [...params, resolve(ROOT, fixture.fixture), "-O0", "-o", made]);
    if (built.status !== 0 || !existsSync(made)) return `does not compile: ${(built.out + built.error).split("\n").find((line) => /rror|\[strict\]| at \//.test(line)) ?? ""}`;
    keep(made, bin);
    removeScratch(place);
  }
  const native = await run(bin, []), missing = fixture.includes.find((text) => !native.out.includes(text)), extra = fixture.excludes.find((text) => native.out.includes(text));
  if (native.status !== 0) return `ends with ${native.status}: ${(native.out + native.error).trim().split("\n").at(-1) ?? ""}`;
  if (missing !== undefined) return `does not print ${missing}`;
  if (extra !== undefined) return `prints ${extra}`;
  if (apart.has(fixture.id)) return "";
  // `console.error` of an executable goes to its output, in red; that of Bun does not.
  const lines = native.out.split("\n").filter((line) => !line.startsWith("\u001b[31m[ERROR]")), wanted = (await runUiFixture(fixture)).stdout.split("\n"), at = wanted.findIndex((line, i) => line !== lines[i]);
  return at < 0 && wanted.length === lines.length ? "" : `line ${at + 1}: native ${JSON.stringify(lines[at]?.slice(0, 90))}, Bun ${JSON.stringify(wanted[at]?.slice(0, 90))}`;
}

const started = performance.now(), waiting = [...chosen()];
const total = waiting.length;
let wrong = 0;
if (part === "") {
  const compiled = [...new Bun.Glob("packages/ts-native-ui*/src/**/*.native.test.ts").scanSync(ROOT)];
  for (const params of [["run", "scripts/test-ui.ts", "exemplos"], ...(compiled.length > 0 ? [["test", "--timeout", "600000", ...compiled.map((file) => `./${file}`)]] : []), ["run", "scripts/ui-chrome.ts"]]) {
    const { status, out, error } = await run("bun", params, STAGE);
    if (status !== 0) wrong += 1;
    console.log((status === 0 ? (out + error).trim().split("\n").at(-1) : out + error) ?? "");
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let fixture = waiting.shift(); fixture !== undefined; fixture = waiting.shift()) {
    const problem = await check(fixture);
    if (problem !== "") wrong += 1;
    console.log(`${problem === "" ? "ok  " : "FAIL"} ${fixture.id} ${problem}`.trimEnd().slice(0, 400));
  }
}));
console.log(`check:ui ${wrong === 0 ? "OK" : `FAILED: ${wrong} wrong`} (${total} of ${fixtures.length} fixtures compiled, ${((performance.now() - started) / 1000).toFixed(0)} s)`);
process.exit(wrong === 0 ? 0 : 1);
