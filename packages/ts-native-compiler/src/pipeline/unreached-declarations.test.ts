import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly, emitProgram } from "../index.ts";

const LIBRARY = `import { console } from "native:console";
export class Base { hi(): string { return "text of Base"; } }
export class Part extends Base { constructor(readonly size: number) { super(); } big(): string { return "text of Part"; } }
export class Loud { static readonly name1 = say("text of Loud"); }
export function say(text: string): string { console.log(text); return text; }
export function make(): string { return "text of make" + new Part(1).big(); }
export const table = { push: make, size: 1 };
export const list: string[] = [];
export const said = say("text of said");
`;
/** Which of the texts of the library are in the program made of `rest`. */
function textsOf(rest: string): string[] {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-unreached-")), entry = join(directory, "entry.ts");
  try {
    writeFileSync(join(directory, "library.ts"), LIBRARY);
    writeFileSync(entry, `import { console } from "native:console";\n${rest}`);
    const made = compileToAssembly({ entry });
    expect(made.success, JSON.stringify(made.diagnostics)).toBe(true);
    return [...new Set([...made.assembly.matchAll(/"text of (\w+)"/g)].map((one) => one[1]!))].sort();
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
// What runs when the module starts: a static field and a constant that calls.
const RUNS = ["Loud", "said"];

test("what nobody names is not there, and what runs by itself is", () => {
  // `push` is a method of `list`, and not the property of `table` that holds `make`.
  expect(textsOf(`import { list } from "./library.ts";\nlist.push("a");\nconsole.log(list.length);\n`)).toEqual(RUNS);
}, 120_000);
test("a local of the same name is not a use", () => {
  expect(textsOf(`import "./library.ts";\nfunction size(table: string[]): number { return table.length; }\nconsole.log(size(["a"]));\n`)).toEqual(RUNS);
}, 120_000);
test("a class brings its base, and a constant what it holds", () => {
  expect(textsOf(`import { Part } from "./library.ts";\nconsole.log(new Part(2).size);\n`)).toEqual(["Base", ...RUNS.slice(0, 1), "Part", "said"]);
  expect(textsOf(`import { table } from "./library.ts";\nconsole.log(table.push());\n`)).toEqual(["Base", "Loud", "Part", "make", "said"]);
}, 120_000);
test("named as a namespace, in a block, and through another module, it stays", () => {
  expect(textsOf(`import * as all from "./library.ts";\nconsole.log(all.make());\n`)).toContain("Part");
  expect(textsOf(`import { make } from "./library.ts";\nfunction run(first: boolean): string { if (first) { const make = "own"; return make; } return make(); }\nconsole.log(run(false));\n`)).toContain("make");
}, 120_000);
test("what a library shows by its name stays", () => {
  expect(textsOf(`import "./library.ts";\nexport function Java_Run_told(): string { return "text of Java"; }\nexport function told(): string { return "text of told"; }\n`)).toEqual(["Java", ...RUNS]);
}, 120_000);
test("a task that goes with who sent it is not asked for by the threads", () => {
  const work = `import { background, parallel } from "native:threads";\nconst work = (turns: number): number => turns * 2;\n`;
  // The lowering reads the call twice here, and one of the two functions of the task has no use.
  expect(textsOf(`${work}console.log((await parallel([1, 2], (turns) => work(turns))).join(" "));\n`)).toEqual([]);
  // Nobody calls who sends it, with another task that stays, and without any.
  expect(textsOf(`${work}function task(): number { return 1; }\nexport function idle(): Promise<number> { return background(task); }\nconsole.log(await background(() => work(1)));\n`)).toEqual([]);
  expect(textsOf(`${work}export function idle(): Promise<number> { return background(() => work(1)); }\nconsole.log("none");\n`)).toEqual([]);
}, 120_000);
/** The functions of the runtime that are in the program made of `source`, as its assembly names them. */
function functionsOf(source: string): ReadonlySet<string> {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-unreached-")), entry = join(directory, "entry.ts");
  try {
    writeFileSync(entry, `import { console } from "native:console";\n${source}`);
    const made = compileToAssembly({ entry });
    expect(made.success, JSON.stringify(made.diagnostics)).toBe(true);
    return new Set([...made.assembly.matchAll(/^\s*_?(__ntsc_\w+):/gm)].map((one) => one[1]!));
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
test("a function of the runtime that nobody names is not there", () => {
  const made = functionsOf(`console.log(Math.abs(-1));\n`);
  expect(made).toContain("__ntsc_math_abs");
  expect(made).not.toContain("__ntsc_math_pow");
}, 120_000);
test("what the emitter calls for an operation stays", () => {
  expect(functionsOf(`const list = { of: 3 };\nlist.of **= 2;\nconsole.log(list.of);\n`)).toContain("__ntsc_math_pow");
  const update = functionsOf(`const bytes = new Uint8Array(2);\nbytes[0] += 3;\nbytes[1]++;\nconsole.log(bytes.length);\n`);
  expect(update).toContain("__ntsc_typed_get");
  expect(update).toContain("__ntsc_typed_set");
  const parsed = functionsOf(`import { JSON } from "native:json";\nconsole.log(JSON.parse<{ n: number }>('{"n":4}').n);\n`);
  expect([...parsed].filter((name) => /^__ntsc_json_(parse_schema_cold|clone_schema)_/.test(name))).toHaveLength(2);
  expect(functionsOf(`import { expect, it } from "native:test";\nit("one", () => { expect(1).toBe(1); });\n`)).toContain("__ntsc_test_mark_failure");
}, 120_000);
test("what the emitter or the host of a library calls by its name stays", () => {
  const observed = functionsOf(`import { performance, PerformanceObserver } from "native:performance";
PerformanceObserver((list) => { console.log(list.getEntries().length); }).observe({ entryTypes: ["mark"] });\nperformance.mark("a");\n`);
  expect(observed).toContain("__ntsc_performance_tick");
  const timed = functionsOf(`import { setTimeout } from "native:timers";\nsetTimeout(() => { console.log("late"); }, 1);\n`);
  expect(timed).toContain("__ntsc_timers_run_until_idle");
  expect(timed).toContain("__ntsc_timers_drain_turn");
}, 120_000);
test("the emitter that asks for a function of the runtime that was taken out stops, and does not write other code", () => {
  const text = { kind: "Literal", value: 1 } as const, program = [{ kind: "expr", ir: text } as const];
  const asked = "ntsc_object_add_key_runtime";
  expect(emitProgram(program, { cut: new Set(["__ntsc_math_pow", "add_key"]) })).toContain("_main");
  expect(() => emitProgram(program, { cut: new Set([asked]) })).toThrow(asked);
  // Called by its symbol, without asking.
  const sum = { kind: "Binary", op: "add", left: { kind: "Identifier", name: "a" }, right: { kind: "StringLiteral", value: "x" } } as const, called = "ntsc_number_to_string_runtime";
  expect(() => emitProgram([{ kind: "decl", name: "a", initializer: text }, { kind: "expr", ir: sum }], { cut: new Set([called]) })).toThrow(called);
});
