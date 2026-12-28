import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assembleParts, assemblyJobs } from "./assemble.ts";

const before = process.env.TS_NATIVE_CACHE;
let folder = "";
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "assemble-")); process.env.TS_NATIVE_CACHE = join(folder, "cache"); });
afterEach(() => {
  if (before === undefined) delete process.env.TS_NATIVE_CACHE; else process.env.TS_NATIVE_CACHE = before;
  rmSync(folder, { recursive: true, force: true });
});

const part = (name: string, value: number): string => `.text\n.globl _${name}\n_${name}:\n  mov x0, #${value}\n  ret\n`;
const driver = ["clang", "-target", "arm64-apple-macosx14.0"];
const rejected = (index: number): string => join(folder, `rejected${index}.s`);

test("only the part that changed is assembled again", () => {
  const first = assembleParts([part("a", 1), part("b", 2)], driver, 2, rejected);
  expect(first?.made).toBe(2);
  const again = assembleParts([part("a", 1), part("b", 2)], driver, 2, rejected);
  expect(again).toEqual({ objects: first!.objects, made: 0 });
  const changed = assembleParts([part("a", 1), part("b", 3)], driver, 2, rejected);
  expect(changed?.made).toBe(1);
  expect(changed!.objects[0]).toBe(first!.objects[0]!);
  expect(changed!.objects[1]).not.toBe(first!.objects[1]!);
});

test("another target, flag or SDK makes another object", () => {
  const text = [part("a", 1)], object = (command: readonly string[]): string => assembleParts(text, command, 1, rejected)!.objects[0]!;
  const objects = [object(driver), object(["clang", "-target", "arm64-apple-macosx13.0"]), object(["clang", "-target", "aarch64-linux-android24"]), object([...driver, "-g"])];
  expect(new Set(objects).size).toBe(objects.length);
  expect(object(driver)).toBe(objects[0]!);
});

test("an object cut in the middle of its writing is made again", () => {
  const [object = ""] = assembleParts([part("a", 1)], driver, 1, rejected)!.objects, whole = readFileSync(object);
  truncateSync(object, 0);
  expect(assembleParts([part("a", 1)], driver, 1, rejected)?.made).toBe(1);
  expect(statSync(object).size).toBe(whole.length);
});

test("a part that does not assemble is left to be looked at, and nothing is kept", () => {
  expect(assembleParts([part("a", 1), "  not an instruction\n"], driver, 2, rejected)).toBeNull();
  expect(readFileSync(rejected(1), "utf8")).toContain("not an instruction");
  expect(existsSync(rejected(0))).toBe(false);
  expect(assembleParts([part("a", 1)], driver, 1, rejected)?.made).toBe(1);
});

test("a computer that is busy still assembles in half of its processors", () => {
  expect(assemblyJobs(8, 0.4)).toBe(7);
  expect(assemblyJobs(8, 3)).toBe(5);
  expect(assemblyJobs(8, 40)).toBe(4);
  expect(assemblyJobs(24, 1)).toBe(12);
  expect(assemblyJobs(1, 9)).toBe(1);
});
