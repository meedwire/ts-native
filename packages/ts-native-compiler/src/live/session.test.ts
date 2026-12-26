import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";
import type { LiveUpdate } from "./session.ts";
import { LOADER, RUNS, TestProgram } from "./test-program.ts";

// One program, alive from the first test to the last: each test changes the file of the one before, as a person does.
const PROGRAM = `import { console } from "native:console";
import { count, make, onTick, text } from "./change.ts";
const listeners: (() => string)[] = [onTick("kept")];
function show(): void {
  const item = make("item");
  console.log("say", text(), item.name, item.size, count, listeners.map((one) => one()).join(";"));
}
${LOADER}`;
const CHANGE = `import "native:string";
export let count = 0;
const names: string[] = ["a", "b"];
export interface Item { name: string; size: number }
export function make(name: string): Item { count += 1; return { name, size: name.length * 2 }; }
export function text(): string { return "one " + names.join(",") + " " + String(count); }
export function onTick(name: string): () => string { return (): string => name + "!"; }
`;

let program: TestProgram;
const line = (): Promise<unknown> => program.line();
const save = (change: (text: string) => string): LiveUpdate => program.save("change.ts", change);

beforeAll(() => { if (RUNS) program = new TestProgram({ "main.ts": PROGRAM, "change.ts": CHANGE }); }, 120_000);
afterAll(() => { if (RUNS) program.close(); });

test.skipIf(!RUNS)("a function takes its new code, and the variables keep what they have", async () => {
  expect(await line()).toBe("say one a,b 1 item 8 1 kept!");
  expect(save((text) => text.replace('"one "', '"two "')).kind).toBe("patch");
  expect(await line()).toBe("say two a,b 2 item 8 2 kept!");
}, 30_000);

test.skipIf(!RUNS)("a function made before the change runs the new code", async () => {
  expect(save((text) => text.replace('name + "!"', 'name + "?"')).kind).toBe("patch");
  expect(await line()).toBe("say two a,b 3 item 8 3 kept?");
}, 30_000);

test.skipIf(!RUNS)("the program takes functions and variables that it did not have", async () => {
  const more = 'const extra = "more ";\nlet calls = 0;\nfunction mark(): string { calls += 1; return String(calls) + " "; }\n';
  expect(save((text) => text.replace('return "two "', "return mark() + extra") + more).kind).toBe("patch");
  expect(await line()).toBe("say 1 more a,b 4 item 8 4 kept?");
}, 30_000);

test.skipIf(!RUNS)("a variable whose text changed gets its value again, and no other does", async () => {
  expect(save((text) => text.replace('["a", "b"]', '["z"]')).kind).toBe("patch");
  expect(await line()).toBe("say 2 more z 5 item 8 5 kept?");
}, 30_000);

test.skipIf(!RUNS)("a mistake is told, and the next save goes on from the last good one", async () => {
  const wrong = save((text) => text.replace("count += 1", 'count += "x"'));
  expect(wrong.kind).toBe("errors");
  expect(save((text) => text.replace("count += 1", "count += 10")).kind).toBe("patch");
  expect(await line()).toBe("say 3 more z 15 item 8 15 kept?");
}, 30_000);

test.skipIf(!RUNS)("the same text is no change", () => {
  program.restore("change.ts");
  expect(program.again("change.ts").kind).toBe("same");
}, 30_000);

test.skipIf(!RUNS)("another shape for what the program already holds asks for a new start", () => {
  const update = save((text) => text.replace("size: number", "size: number; more: number").replace("length * 2", "length * 2, more: 1"));
  expect(update.kind).toBe("restart");
}, 30_000);

// What is asked for with nothing of this has nothing of this, and is the same text that it always was.
test("a program that is not live has no way in for code", () => {
  const at = mkdtempSync(join(tmpdir(), "ntsc-not-live-")), entry = join(at, "main.ts");
  writeFileSync(entry, CHANGE);
  for (const platform of ["darwin", "linux", "android"] as const) {
    const made = compileToAssembly({ entry, arch: "arm64", platform, format: platform === "darwin" ? "macho" : "elf", artifactMode: platform === "android" ? "shared" : "executable" });
    if (!made.success) throw new Error(`${platform}: ${made.diagnostics.map((one) => one.formatted).join("\n")}`);
    expect(made.assembly).not.toMatch(/__ntsc_live|ntsc_door/);
  }
  rmSync(at, { recursive: true, force: true });
}, 60_000);
