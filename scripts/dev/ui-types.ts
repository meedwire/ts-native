#!/usr/bin/env bun
/**
 * The types of the UI programs, by the checker of the compiler in the Strong mode, with no code made: what Bun runs without a look at.
 *
 *   bun run scripts/dev/ui-types.ts apps        the program that `ts-native build` makes for macOS of each app of `examples/` and `fixtures/screens/`
 *   bun run scripts/dev/ui-types.ts fixtures    the `run` fixtures of UI of the matrix
 *
 * All the programs of a unit are one program for the compiler (the project `scripts/dev/ui-types/`), so the engine is checked once and not once
 * for each. The answer is kept by the content of the sources. `bun run test:ui` runs both.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { relative, resolve } from "node:path";
import { keep, kept, removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { APP_ROOTS, appFolders } from "../lib/app-folder.ts";
import { sourceStamp } from "../lib/build-cache.ts";
import { loadUiFixtures } from "./bun-ui-harness.ts";
import { FILES_VARIABLE } from "./ui-types/packages/programs/files.ts";

const ROOT = resolve(import.meta.dir, "../..");
const APP_ENTRIES = ["ui.tsx", "main.tsx"];
const SOURCES = ["package.json", "bun.lock", "packages", ...APP_ROOTS, "scripts/dev/ui-types*", ":(exclude)*.test.ts", ":(exclude)*.test.tsx", ":(exclude)*.md"];

export interface Unit { artifactMode: "shared" | "executable"; files: string[]; sources: string[] }
/** `whole`: the check got to the types of every file. An error before them (a module that is not there) ends it. */
export interface Checked { errors: string[]; whole: boolean }

/** An example with no entry known here is an error: it would be left out with nobody told. */
export function appEntries(folders: Iterable<string> = appFolders().values()): string[] {
  return [...folders].map((folder) => {
    const entry = APP_ENTRIES.map((name) => resolve(folder, name)).find((file) => existsSync(file));
    if (entry === undefined) throw new Error(`${relative(ROOT, folder)} has no ${APP_ENTRIES.join(" nor ")}: an app has one, anything else has another place`);
    return entry;
  });
}

export async function unitOf(name: string): Promise<Unit> {
  if (name === "apps") return { artifactMode: "shared", files: appEntries(), sources: [] };
  if (name !== "fixtures") throw new Error("which: apps or fixtures");
  const files = (await loadUiFixtures()).map((one) => resolve(ROOT, one.fixture));
  return { artifactMode: "executable", files: [...new Set(files)], sources: ["fixtures/checks/ts-native-ui"] };
}

/** What is wrong in the types of a unit, a line for each error, with paths from the root of the repository. */
export async function typeErrors(unit: Unit): Promise<Checked> {
  const { compileToAssembly, createCompilerSession } = await import("../../packages/ts-native-compiler/src/index.ts");
  process.env[FILES_VARIABLE] = unit.files.join("\n");
  const { success, diagnostics } = compileToAssembly({
    entry: resolve(import.meta.dir, "ui-types/entry.ts"), artifactMode: unit.artifactMode, platform: "darwin", diagnosticsOnly: true,
  }, createCompilerSession());
  const errors = diagnostics.filter((one) => one.severity === "error");
  if (success !== (errors.length === 0)) throw new Error("the compiler refused the programs and did not say why");
  const lines = errors.map((one) => one.formatted.replace(/^\[compile\] /, "").replaceAll(`${ROOT}/`, "").replaceAll("\n", " "));
  const whole = errors.every((one) => one.source === "typescript" || one.source === "strict" || one.source === "feature");
  return { errors: whole ? lines : [...lines, "the other files were not checked: correct this one first"], whole };
}

if (import.meta.main) {
  const name = process.argv[2] ?? "", unit = await unitOf(name), started = performance.now();
  const list = unit.files.map((file) => relative(ROOT, file)).join("\n");
  const place = kept("ui-types", `${name}-${sourceStamp(ROOT, [...SOURCES, ...unit.sources], [Bun.version, release(), list])}`), known = existsSync(place);
  let errors: string[] = known ? readFileSync(place, "utf8").split("\n").filter((line) => line !== "") : [];
  if (!known) {
    const checked = await typeErrors(unit);
    errors = checked.errors;
    if (checked.whole) {
      const folder = scratchFolder("ui-types"), made = resolve(folder, "errors");
      writeFileSync(made, errors.join("\n"));
      keep(made, place);
      removeScratch(folder);
    }
  }
  // In the words of `bun test`, which `scripts/test-ui.ts` reads.
  for (const line of errors) console.log(`(fail) ${line}`);
  console.log(` ${errors.length === 0 ? unit.files.length : 0} pass\n ${errors.length} fail`);
  console.log(`types of ${unit.files.length} ${name}: ${known ? "as kept" : `${((performance.now() - started) / 1000).toFixed(1)} s, ${(process.cpuUsage().user / 1e6).toFixed(1)} s of CPU`}`);
  process.exit(errors.length === 0 ? 0 : 1);
}
