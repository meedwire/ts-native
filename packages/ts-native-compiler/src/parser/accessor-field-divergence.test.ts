import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../index.ts";
import { findAccessorFieldDivergences } from "./accessor-field-divergence.ts";

function analyze(text: string) {
  const source = ts.createSourceFile("accessor-field.ts", text, ts.ScriptTarget.Latest, true);
  const options: ts.CompilerOptions = { strict: true, noEmit: true };
  const base = ts.createCompilerHost(options);
  const program = ts.createProgram({
    rootNames: [source.fileName],
    options,
    host: {
      ...base,
      fileExists: (path) => path === source.fileName || base.fileExists(path),
      readFile: (path) => path === source.fileName ? source.text : base.readFile(path),
      getSourceFile: (path, languageVersion) => path === source.fileName ? source : base.getSourceFile(path, languageVersion),
    },
  });
  return findAccessorFieldDivergences([source], program.getTypeChecker());
}

const SHAPE = "interface HasRules { readonly rules: string[] }\n";
const GETTER_CLASS = "class Impl { get rules(): string[] { return []; } }\n";

test("a getter class entering a type that declares the field is rejected, by declaration and by argument", () => {
  const found = analyze(`${SHAPE}${GETTER_CLASS}const a: HasRules = new Impl();\nfunction use(h: HasRules): number { return h.rules.length; }\nuse(new Impl());\n`);
  expect(found.map((divergence) => divergence.property)).toEqual(["rules", "rules"]);
});

test("the getter read through its own class, or through a type that declares the getter, is fine", () => {
  expect(analyze(`${GETTER_CLASS}const a = new Impl();\nconsole.log(a.rules.length);\n`)).toEqual([]);
  expect(analyze(`class Box { get rules(): string[] { return []; } }\nclass Other { get rules(): string[] { return []; } }\nconst b: Box = new Other();\n`)).toEqual([]);
});

test("a class that holds the field in a plain property is fine", () => {
  expect(analyze(`${SHAPE}class Plain { readonly rules: string[] = []; }\nconst a: HasRules = new Plain();\n`)).toEqual([]);
});

test("of a union, only the member that the value enters counts", () => {
  const data = "class Data { private kept = 1; get length(): number { return this.kept; } }\nclass List { private items = 2; readonly length: number = 0; }\n";
  expect(analyze(`${data}function put(value: Data | List | string): void {}\nput(new Data());\n`)).toEqual([]);
  const found = analyze(`${SHAPE}${GETTER_CLASS}function put(value: HasRules | string): void {}\nput(new Impl());\n`);
  expect(found.map((divergence) => divergence.property)).toEqual(["rules"]);
});

test("a value that a generic function reads by its constraint", () => {
  const read = "function read<V extends number | HasRules>(make: () => V): number { const it = make(); return typeof it === 'number' ? 0 : it.rules.length; }\n";
  expect(analyze(`${SHAPE}${GETTER_CLASS}${read}read(() => new Impl());\nread(() => 1);\n`).map((divergence) => divergence.property)).toEqual(["rules"]);
  expect(analyze(`interface HasRules { get rules(): string[] }\n${GETTER_CLASS}${read}read(() => new Impl());\n`)).toEqual([]);
});

test("a field where the type declares a getter", () => {
  const sum = "interface Sum { get x(): number }\nclass Field implements Sum { x = 2; }\nclass Getter implements Sum { get x(): number { return 3; } }\nfunction read(one: Sum): number { return one.x; }\n";
  expect(analyze(`${sum}read(new Getter());\n`)).toEqual([]);
  expect(analyze(`${sum}read(new Field());\n`).map((divergence) => divergence.property)).toEqual(["x"]);
  expect(analyze(`${sum}read({ x: 1 });\n`).map((divergence) => divergence.property)).toEqual(["x"]);
});

test("an abstract member and what implements it are of the same kind", () => {
  const base = "abstract class Base { abstract readonly x: number; abstract get y(): number; }\n";
  expect(analyze(`${base}class Good extends Base { readonly x = 1; get y(): number { return 2; } }\n`)).toEqual([]);
  expect(analyze(`${base}class Bad extends Base { get x(): number { return 1; } constructor(readonly y: number) { super(); } }\n`).map((divergence) => divergence.property)).toEqual(["x", "y"]);
});

test("a check of the types only tells it too", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-accessor-field-"));
  try {
    const entry = join(directory, "entry.ts");
    writeFileSync(entry, `${SHAPE}${GETTER_CLASS}const a: HasRules = new Impl();\n`);
    const result = compileToAssembly({ entry, diagnosticsOnly: true });
    expect(result.success).toBe(false);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n")).toContain("`rules` é um getter na classe do valor");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
