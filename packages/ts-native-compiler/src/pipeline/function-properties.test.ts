import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const STACK = `import { console } from "native:console";
function part(): string { return "text of the part"; }
export function Stack(): string { return "the stack"; }
Stack.Part = part;
`;
function holdsPart(rest: string): boolean {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-function-properties-")), entry = join(directory, "entry.ts");
  try {
    writeFileSync(join(directory, "stack.ts"), STACK);
    writeFileSync(entry, rest);
    const made = compileToAssembly({ entry });
    expect(made.success, JSON.stringify(made.diagnostics)).toBe(true);
    return /Part"/.test(made.assembly);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test("a property of a function that nobody names is not written", () => {
  expect(holdsPart(`import { console } from "native:console";\nimport "./stack.ts";\nconsole.log("x");\n`)).toBe(false);
}, 120_000);
test("nor one whose value is a constant that holds the function", () => {
  const typed = `import { console } from "native:console";
function part(): string { return "part"; }
function stack(): string { return "stack"; }
const typedPart: () => string = part;
stack.Part = typedPart;
`;
  expect(holdsPart(typed + `console.log("x");\n`)).toBe(false);
  expect(holdsPart(typed + `console.log(stack.Part());\n`)).toBe(true);
}, 120_000);
test("it stays when the function is named, by itself or as a value", () => {
  expect(holdsPart(`import { console } from "native:console";\nimport { Stack } from "./stack.ts";\nconsole.log(Stack.Part());\n`)).toBe(true);
  expect(holdsPart(`import { console } from "native:console";\nimport * as all from "./stack.ts";\nconsole.log(all.Stack());\n`)).toBe(true);
}, 120_000);
test("a property read through another one stays: `Menu.Item.Part`", () => {
  const menu = `import { console } from "native:console";
function part(): string { return "part"; }
function itemOf(): string { return "item"; }
function Menu(): string { return "menu"; }
itemOf.Part = part;
Menu.Item = itemOf;
`;
  expect(holdsPart(menu + `console.log(Menu.Item.Part());\n`)).toBe(true);
  expect(holdsPart(menu + `console.log("x");\n`)).toBe(false);
}, 120_000);
