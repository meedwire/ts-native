import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { boundedFolder, bytesOf, cacheEntries, cacheLimit, cacheRoot, clearCache, keep, kept, scratchFolder, scratchRoot, sweepCache } from "./cache-root.ts";

const MODULE = resolve(import.meta.dir, "cache-root.ts"), HOUR = 3_600_000;
const before = { root: process.env.TS_NATIVE_CACHE, limit: process.env.TS_NATIVE_CACHE_MAX_MB };
let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cache-"));
  process.env.TS_NATIVE_CACHE = root;
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  for (const [name, value] of [["TS_NATIVE_CACHE", before.root], ["TS_NATIVE_CACHE_MAX_MB", before.limit]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});

function entry(name: string, bytes: number, hoursAgo: number): string {
  const made = join(scratchFolder("make"), name), place = kept("kind", name), used = new Date(Date.now() - hoursAgo * HOUR);
  writeFileSync(made, new Uint8Array(bytes));
  keep(made, place);
  utimesSync(place, used, used);
  return place;
}
const program = (body: string): string[] => ["-e", `import { keep, kept, scratchFolder } from ${JSON.stringify(MODULE)}; import { writeFileSync } from "node:fs"; import { join } from "node:path"; ${body}`];

test("the folder and the limit are of who uses the packages", () => {
  expect(cacheRoot()).toBe(root);
  process.env.TS_NATIVE_CACHE_MAX_MB = "3";
  expect(cacheLimit()).toBe(3 * 1024 * 1024);
  process.env.TS_NATIVE_CACHE_MAX_MB = "much";
  expect(cacheLimit()).toBe(2048 * 1024 * 1024);
});

test("above the limit, what was not used for longest goes", () => {
  const old = entry("old", 400, 5), middle = entry("middle", 400, 4), young = entry("young", 400, 3);
  expect(sweepCache(1200)).toEqual({ removed: 0, freed: 0, left: 1200 });
  // Used again: it is not the first to go any more.
  kept("kind", "old");
  expect(sweepCache(1000)).toEqual({ removed: 1, freed: 400, left: 800 });
  expect([existsSync(old), existsSync(middle), existsSync(young)]).toEqual([true, false, true]);
});

test("what another process may have open stays, and what nobody used for a month goes", () => {
  const open = entry("open", 900, 0), forgotten = entry("forgotten", 1, 24 * 31);
  expect(sweepCache(100).removed).toBe(1);
  expect([existsSync(open), existsSync(forgotten)]).toEqual([true, false]);
});

test("a folder is one entry, and goes whole", () => {
  const made = scratchFolder("make"), place = kept("kind", "folder"), used = new Date(Date.now() - HOUR);
  mkdirSync(join(made, "in"));
  writeFileSync(join(made, "in/a"), "12345");
  keep(made, place);
  utimesSync(place, used, used);
  expect(cacheEntries().map((one) => [one.kind, one.name, one.bytes])).toEqual([["kind", "folder", 5]]);
  sweepCache(1);
  expect(existsSync(place)).toBe(false);
});

test("the program that makes entries leaves the cache under the limit when it ends", () => {
  for (let i = 0; i < 5; i++) entry(`e${i}`, 400_000, 9 - i);
  const ran = spawnSync("bun", program(`const made = join(scratchFolder("make"), "x"); writeFileSync(made, "x"); keep(made, kept("kind", "x"));`), { env: { ...process.env, TS_NATIVE_CACHE_MAX_MB: "1" }, encoding: "utf8" });
  expect(ran.stderr).toBe("");
  expect(cacheEntries().reduce((sum, one) => sum + one.bytes, 0)).toBeLessThanOrEqual(1024 * 1024);
  expect(existsSync(join(root, "kind/x"))).toBe(true);
  expect(readdirSync(scratchRoot()).filter((name) => !name.startsWith(`${process.pid}-`))).toEqual([]);
});

test("the work of a killed process goes with the next one, and the one of a live process stays", async () => {
  const child = spawn("bun", program(`writeFileSync(join(scratchFolder("work"), "big"), "12345"); console.log("ready"); setInterval(() => {}, 1000);`), { env: process.env });
  await new Promise((ready) => { child.stdout.once("data", ready); });
  const work = readdirSync(scratchRoot()).find((name) => name.startsWith(`${child.pid}-`)) ?? "";
  expect(work).not.toBe("");
  sweepCache();
  expect(existsSync(join(scratchRoot(), work, "big"))).toBe(true);
  const ended = new Promise((done) => { child.once("exit", done); });
  child.kill("SIGKILL");
  await ended;
  expect(sweepCache().freed).toBe(5);
  expect(existsSync(join(scratchRoot(), work))).toBe(false);
});

test("a folder older than the process that has its number now is of nobody", () => {
  const folder = join(scratchRoot(), `${process.ppid}-work-x`);
  mkdirSync(folder, { recursive: true });
  // The time a folder was made cannot be set back past the start of a process, so the process is one that starts after.
  const child = spawn("sleep", ["5"]), later = join(scratchRoot(), `${child.pid}-work-y`);
  mkdirSync(later);
  sweepCache();
  expect([existsSync(folder), existsSync(later)]).toEqual([true, true]);
  child.kill();
});

test("many processes make, use and sweep the same entries at once", async () => {
  const body = `for (let i = 0; i < 60; i++) { const place = kept("kind", "e" + i % 12); let made = join(scratchFolder("make"), "x"); writeFileSync(made, "v" + i % 12 + "x".repeat(2000)); keep(made, place); }
    const { sweepCache } = await import(${JSON.stringify(MODULE)}); const { readdirSync, readFileSync } = await import("node:fs");
    for (let i = 0; i < 20; i++) { sweepCache(9000, Date.now() + 3600000); for (const name of readdirSync(join(process.env.TS_NATIVE_CACHE, "kind"))) { let text = ""; try { text = readFileSync(join(process.env.TS_NATIVE_CACHE, "kind", name), "utf8"); } catch { continue; } if (!text.startsWith("v" + name.slice(1) + "x") || text.length < 2002) throw new Error("half of " + name); } }`;
  const ended = await Promise.all([1, 2, 3, 4].map(() => new Promise<string>((done) => {
    const child = spawn("bun", program(body), { env: process.env });
    let said = "";
    child.stderr.on("data", (part: Buffer) => { said += part.toString(); });
    child.on("close", (status) => done(`${status} ${said}`));
  })));
  expect(ended).toEqual(["0 ", "0 ", "0 ", "0 "]);
}, 30_000);

test("two processes that make the same entry leave one, whole", () => {
  const first = scratchFolder("a"), second = scratchFolder("b"), place = kept("kind", "same");
  writeFileSync(join(first, "x"), "first");
  writeFileSync(join(second, "x"), "second");
  keep(first, place);
  keep(second, place);
  expect(readFileSync(join(place, "x"), "utf8")).toBe("first");
  expect(existsSync(second)).toBe(false);
});

test("clearing takes all but what a process may have open", () => {
  entry("idle", 10, 1);
  entry("now", 5, 0);
  mkdirSync(boundedFolder("base"), { recursive: true });
  writeFileSync(join(boundedFolder("base"), "db"), "1234567");
  const work = scratchFolder("work");
  expect(clearCache()).toEqual({ removed: 1, freed: 10, left: 12 });
  expect(clearCache(Date.now() + HOUR)).toEqual({ removed: 2, freed: 12, left: 0 });
  expect(existsSync(work)).toBe(true);
  expect(bytesOf(root)).toBe(0);
});
