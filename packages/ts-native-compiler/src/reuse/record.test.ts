import { afterAll, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildKey, currentRecord, depsIn, madeOf, seenNow, traceBuild, writeRecord } from "./record.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-record-")));
// What is in the cache is not looked at, and the folder of a test is in it.
const cache = process.env.TS_NATIVE_CACHE;
process.env.TS_NATIVE_CACHE = join(root, "out/cache");
afterAll(() => {
  if (cache === undefined) delete process.env.TS_NATIVE_CACHE; else process.env.TS_NATIVE_CACHE = cache;
  rmSync(root, { recursive: true, force: true });
});
const at = (name: string): string => join(root, name), record = at("out/kept.json"), made = at("out/made.txt");
// Of long ago, as what is there before a compilation begins.
function put(name: string, text: string): void {
  writeFileSync(at(name), text);
  utimesSync(at(name), 1_700_000_000, 1_700_000_000);
}
const MAKER = `import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mark } from "./part.ts";
const parts = [mark, readFileSync("input.txt", "utf8"), existsSync("more.txt") ? "more" : "", readdirSync("pages").sort().join()];
if (process.env.SAVES) writeFileSync("input.txt", "saved meanwhile");
writeFileSync("out/made.txt", parts.join("|"));
`;
beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  for (const folder of ["out", "pages"]) mkdirSync(at(folder), { recursive: true });
  put("make.ts", MAKER);
  put("part.ts", 'export const mark = "one";');
  put("input.txt", "text");
  put("pages/home.txt", "");
  utimesSync(at("pages"), 1_700_000_000, 1_700_000_000);
});
// As `buildMacApp` does. Returns whether there was something to do.
function make(env: Record<string, string> = {}): boolean {
  const key = buildKey(["make"]);
  if (currentRecord(record, key) !== undefined) return false;
  const tracer = traceBuild(at("out/trace.json"), root);
  const done = spawnSync("bun", [...tracer.bun, "make.ts"], { cwd: root, env: { ...process.env, ...tracer.env, ...env }, encoding: "utf8" });
  expect(done.stderr).toBe("");
  const seen = tracer.seen(at("out"));
  if (seen !== undefined) writeRecord(record, { version: 1, key, deps: seen, made: madeOf([made]), notes: {} });
  return true;
}

test("nothing to do a second time, and all of it again when what was read says something else", () => {
  expect([make(), make()]).toEqual([true, false]);
  const changes: [name: string, change: () => void, after: string][] = [
    ["a file that it read", () => put("input.txt", "other"), "one|other||home.txt"],
    ["its own code", () => put("part.ts", 'export const mark = "two";'), "two|other||home.txt"],
    ["a file that was not there", () => put("more.txt", ""), "two|other|more|home.txt"],
    ["a name in a folder that it listed", () => put("pages/about.txt", ""), "two|other|more|about.txt,home.txt"],
    ["a file that is gone", () => rmSync(at("more.txt")), "two|other||about.txt,home.txt"],
  ];
  for (const [name, change, after] of changes) {
    change();
    expect([name, make(), readFileSync(made, "utf8"), make()]).toEqual([name, true, after, false]);
  }
});

test("a file that was saved with the same in it, or that came back to it, is the same", () => {
  make();
  writeFileSync(at("input.txt"), "text");
  expect(make()).toBe(false);
  put("input.txt", "other");
  expect(currentRecord(record, buildKey(["make"]))).toBeUndefined();
  put("input.txt", "text");
  expect(make()).toBe(false);
});

test("what was made and then changed or lost is made again", () => {
  make();
  writeFileSync(made, "of someone else");
  expect(make()).toBe(true);
  rmSync(made);
  expect(make()).toBe(true);
  expect(make()).toBe(false);
});

test("a file saved while it was read leaves no record", () => {
  expect(make({ SAVES: "1" })).toBe(true);
  expect(currentRecord(record, buildKey(["make"]))).toBeUndefined();
});

test("the key has what was asked and the variables that change a program, and not how many processes work", () => {
  const key = buildKey(["make"]), withVariable = (name: string): string => {
    process.env[name] = "7";
    try { return buildKey(["make"], /^OF_THE_APP/); } finally { delete process.env[name]; }
  };
  expect(buildKey(["make", "-O2"])).not.toBe(key);
  for (const name of ["NTSC_KEEP_SYMBOLS", "SDKROOT", "OF_THE_APP_X"]) expect(withVariable(name)).not.toBe(key);
  for (const name of ["NTSC_ASM_JOBS", "NTSC_LIVE_CHANNEL", "TS_NATIVE_CACHE_MAX_MB"]) expect(withVariable(name)).toBe(key);
});

test("a folder is what is in it and which names it has", () => {
  const key = "key", seen = seenNow(depsIn(at("pages")));
  writeRecord(record, { version: 1, key, deps: seen, made: [], notes: {} });
  expect(currentRecord(record, key)).toBeDefined();
  put("pages/new.txt", "");
  expect(currentRecord(record, key)).toBeUndefined();
});
