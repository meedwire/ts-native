import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../index.ts";
import { createNativeTsCompilerOptions } from "../pipeline/compiler-options.ts";
import { INSTEAD, SUPPORTED } from "./lib-members.ts";

const dir = mkdtempSync(join(tmpdir(), "library-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A value of each class of the library, to read all of its members. Strings, Map, Set and Date have no line: a rule of their own says what they have. */
const VALUES: Record<string, string> = {
  Symbol: "Symbol('a')", Object: "({ a: 1 })", Function: "((a: number): number => a)", Boolean: "true", Number: "(1.5)", RegExpExecArray: "/a/.exec('a')!", RegExpMatchArray: "'a'.match(/a/)!", RegExp: "/a/g",
  RegExpIndicesArray: "/a/d.exec('a')!.indices!", Error: "new Error('x')", AggregateError: "new AggregateError([1])", ReadonlyArray: "([1] satisfies readonly number[])", Array: "[1]", ArrayIterator: "[1].values()", Promise: "Promise.resolve(1)",
  ArrayBuffer: "new ArrayBuffer(8)", DataView: "new DataView(new ArrayBuffer(8))", Uint8Array: "new Uint8Array(2)", Float64Array: "new Float64Array(2)", Generator: "(function* () { yield 1; })()", AsyncGenerator: "(async function* () { yield 1; })()",
  Math: "Math", JSON: "JSON", Atomics: "Atomics",
  ...Object.fromEntries(["Object", "Function", "String", "Boolean", "Number", "RegExp", "Error", "Array", "Promise", "ArrayBuffer", "DataView", "Uint8Array", "Float64Array", "Symbol", "BigInt", "Date"].map((name) => [`${name}Constructor`, name])),
};

function library(): { values: string[]; members: [string, string][] } {
  const root = join(dir, "empty.ts");
  writeFileSync(root, "export {};");
  const program = ts.createProgram([root], createNativeTsCompilerOptions()), values = new Set<string>(), members = new Map<string, [string, string]>();
  for (const source of program.getSourceFiles().filter((one) => program.isSourceFileDefaultLibrary(one))) for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) for (const { name } of statement.declarationList.declarations) values.add(name.getText(source));
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) values.add(statement.name.text);
    if (!ts.isInterfaceDeclaration(statement)) continue;
    const owner = statement.name.text, value = VALUES[owner];
    if (value !== undefined) for (const { name } of statement.members) {
      if (name !== undefined) members.set(`${owner}.${name.getText(source)}`, [value, ts.isIdentifier(name) ? `.${name.text}` : ts.isComputedPropertyName(name) ? name.getText(source) : `[${name.getText(source)}]`]);
    }
  }
  return { values: [...values], members: [...members.values()] };
}

test("every name of the library works, or is refused with what to use", () => {
  const { values, members } = library(), entry = join(dir, "all.ts");
  expect(values.length).toBeGreaterThan(50);
  expect(members.length).toBeGreaterThan(300);
  const pieces = [...values.map((name) => `const r = ${name}; console.log(typeof r);`), ...values.map((name) => `console.log({ a: 1 } instanceof ${name});`), ...members.map(([value, member]) => `console.log(typeof ${value}${member});`)];
  writeFileSync(entry, ["import { console } from 'native:console'; import 'native:string'; import { JSON } from 'native:json';", ...pieces.map((piece) => `{ ${piece} }`)].join("\n"));
  const said = new Map<number, string>();
  for (const { formatted, message } of compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics) {
    const line = Number(/all\.ts:(\d+)/.exec(formatted)?.[1] ?? 0);
    if (!said.has(line)) said.set(line, message);
  }
  expect(said.get(0)).toBeUndefined();
  // Without a `;` it says only what is refused. The right side of `instanceof` that is not a class is an error of the program, and TypeScript says it well.
  const poor = pieces.flatMap((piece, i) => { const why = said.get(i + 2); return why === undefined || / (use|exige import) /.test(why) || why.includes("; ") || /right-hand side of an 'instanceof'/.test(why) ? [] : [`${piece} => ${why}`]; });
  expect(poor).toEqual([]);
}, 60_000);

test("the table of the typed arrays has what the classes of the runtime have", () => {
  const file = join(import.meta.dir, "../features/typedarray/runtime/index.ts"), source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const runtime = source.statements.filter(ts.isClassDeclaration).find((one) => one.name?.text === "__ntsc_TypedArray");
  const has = runtime?.members.flatMap((one) => ts.isMethodDeclaration(one) && ts.isIdentifier(one.name) && !one.name.text.startsWith("_") ? [one.name.text] : []) ?? [];
  expect(has.sort()).toEqual([...SUPPORTED.get("Float64Array")!.called].sort());
});

test("what is said to use instead is only of what does not work", () => {
  const works = [...INSTEAD.keys()].filter((key) => { const [owner, name] = key.split("."), known = SUPPORTED.get(owner!); return known?.called.has(name!) === true || known?.read.has(name!) === true; });
  expect(works).toEqual([]);
});
