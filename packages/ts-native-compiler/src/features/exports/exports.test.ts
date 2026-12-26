import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The library `total.ts`, as a program of Swift sees it (fixtures/checks/exports). For Kotlin: scripts/android/run-on-art.ts.
const root = resolve(import.meta.dir, "../../../../.."), arch = process.arch === "arm64" ? "arm64" : "x86_64", onMac = test.if(process.platform === "darwin");
let place = "";
beforeAll(() => { place = mkdtempSync(join(tmpdir(), "exports-")); });
afterAll(() => { rmSync(place, { recursive: true, force: true }); });

function run(command: string, args: string[]): { ok: boolean; log: string } {
  const done = spawnSync(command, args, { cwd: root, encoding: "utf8" });
  return { ok: done.status === 0, log: done.stdout + done.stderr };
}
const compile = (entry: string, ...more: string[]): { ok: boolean; log: string } => run("bun", ["cli.ts", "compile", entry, "-o", join(place, "total.dylib"), "-O2", ...more]);
const library = (entry: string): { ok: boolean; log: string } => compile(entry, "--artifact=shared", "--module=Total");
const swift = (source: string): { ok: boolean; log: string } => run("xcrun", ["swiftc", "-swift-version", "5", "-target", `${arch}-apple-macos14.0`, "-I", place, source, join(place, "total.dylib"), "-Xlinker", "-rpath", "-Xlinker", place, "-o", join(place, "app")]);
function swiftOf(code: string): { ok: boolean; log: string } {
  const source = join(place, "main.swift");
  writeFileSync(source, `import Total\nimport Foundation\n${code}\n`);
  return swift(source);
}

onMac("a program of Swift calls what the entry exports, with the types that it wrote", () => {
  expect(library("fixtures/checks/exports/total.ts")).toMatchObject({ ok: true });
  expect(swift("fixtures/checks/exports/total.swift")).toEqual({ ok: true, log: "" });
  expect(run(join(place, "app"), ["200"]).log).toContain("TOTAL_DONE");
}, 120_000);

onMac("what has no form in Swift says why where it is used", () => {
  const { log } = swiftOf("_ = Total.priced(1)\n_ = Total.TAX");
  expect(log).toContain("the parameter price is a Price, which has no form outside of the program");
  expect(log).toContain("only functions go out of the program");
}, 60_000);

onMac("another thread, and an integer that is not one, stop the program with the reason", () => {
  expect(swiftOf("_ = Total.total([1])\nThread.detachNewThread { _ = Total.total([1]) }\nsleep(5)").log).toBe("");
  expect(run(join(place, "app"), []).log).toContain("Total: a program belongs to the thread that first called it");
  expect(swiftOf("_ = Total.broken()").log).toBe("");
  expect(run(join(place, "app"), []).log).toContain("Total.broken answered 1.5, which is not one of Int32");
}, 60_000);

onMac("another signature in TypeScript is an error in Swift", () => {
  const entry = join(place, "changed.ts");
  writeFileSync(entry, "export function total(prices: string): number { return 1; }\n");
  expect(library(entry)).toMatchObject({ ok: true });
  expect(swiftOf("_ = Total.total([10, 20])").log).toContain("cannot convert value of type '[Int]' to expected argument type 'String'");
}, 60_000);

test("a name that is not one of a module, or a program that nobody calls, is refused", () => {
  const entry = "fixtures/checks/exports/total.ts";
  if (process.platform === "darwin") {
    expect(compile(entry, "--artifact=shared", "--module=total").log).toContain("--module=total is not the name of a module of Swift");
    expect(compile(entry, "--module=Total").log).toContain("--module needs --artifact=shared");
  }
  expect(compile(entry, "--artifact=shared", "--platform=android", "--format=elf", "--module=com.example.total").log).toContain("is not the name of an object of Kotlin");
}, 30_000);
