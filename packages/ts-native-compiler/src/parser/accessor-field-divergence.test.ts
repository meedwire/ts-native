import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../index.ts";
import { findAccessorFieldDivergences } from "./accessor-field-divergence.ts";

/** The files of the TypeScript library, read once for all the cases. */
const library = new Map<string, ts.SourceFile | undefined>();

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
      getSourceFile: (path, languageVersion) => {
        if (path === source.fileName) return source;
        if (!library.has(path)) library.set(path, base.getSourceFile(path, languageVersion));
        return library.get(path);
      },
    },
  });
  return findAccessorFieldDivergences([source], program.getTypeChecker());
}

test("the getters of the answer of fetch are seen in a program that writes no getter", () => {
  const folder = mkdtempSync(join(tmpdir(), "accessor-library-"));
  try {
    const entry = join(folder, "main.ts");
    writeFileSync(entry, "interface Answer { status: number; text(): Promise<string> }\ntype Ask = (url: string) => Promise<Answer>;\nexport const ask: Ask = async (url) => await fetch(url);\n");
    const result = compileToAssembly({ entry, diagnosticsOnly: true });
    expect(result.diagnostics.some((one) => one.message.startsWith("`status` é um getter na classe do valor"))).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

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

test("a copy by spread or by rest does not have the getters that the type still says it has", () => {
  const view = "class View { get status(): string { return 'ok'; } readonly size = 1; }\ntype Ok = View & { readonly status: 'ok' };\ndeclare const one: Ok;\n";
  const names = (text: string) => analyze(`${view}${text}\n`).map((divergence) => divergence.property);
  expect(names("const copy = { ...one };")).toEqual(["status"]);
  expect(names("const { size, ...rest } = one;")).toEqual(["status"]);
  expect(names("function read({ size, ...rest }: Ok): void {}")).toEqual(["status"]);
  // Said again after it, or taken out by name, it is not read from the copy.
  expect(names("const copy = { ...one, status: one.status };")).toEqual([]);
  expect(names("const { status, ...rest } = one;")).toEqual([]);
  // Of the class alone, TypeScript already takes them out.
  expect(names("const copy = { ...new View() };")).toEqual([]);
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

// Each of these read `undefined`, and said nothing.
test("a getter that enters a field inside of something else", () => {
  const given = `${SHAPE}${GETTER_CLASS}const it = new Impl(), all = [it];\nconst one = (h: HasRules): number => h.rules.length;\nconst count = (list: HasRules[]): number => list.length;\n` +
    "function run<T, C>(value: T, options: { readonly combine: (value: T) => C }): C { return options.combine(value); }\n";
  for (const use of [
    "const a: HasRules = it;", "const a: { readonly item: HasRules } = { item: it };", "const item = it, a: { readonly item: HasRules } = { item };", "count(all);", "all.map(one);",
    "run(it, { combine: one });", "run(all, { combine: count });", "run(it, { combine: (h: HasRules) => h.rules });",
    "function show(make: () => HasRules): void {}\nfunction give(): Impl { return it; }\nshow(give);", "const a: Promise<HasRules> = Promise.resolve(it).then((done) => done);",
  ]) expect([use, [...new Set(analyze(`${given}${use}\n`).map((divergence) => divergence.property))]]).toEqual([use, ["rules"]]);
  for (const use of ["run(it, { combine: (h) => h.rules });", "run(all, { combine: (list) => list.map((h) => h.rules) });", "const b = [it, new Impl()];", "all.map((h) => h.rules);"]) {
    expect([use, analyze(`${given}${use}\n`)]).toEqual([use, []]);
  }
});

test("a getter in a field of an object that changes its type as a whole", () => {
  const given = `${SHAPE}${GETTER_CLASS}interface Holder { item: Impl; name: string }\nconst holder: Holder = { item: new Impl(), name: "" };\n`;
  const messages = (text: string) => analyze(`${given}${text}\n`).map((one) => one.message.split("`")[1]);
  for (const use of [
    "const b: { item: HasRules } = holder;", "function show(b: { item: HasRules }): void {}\nshow(holder);", "const b: { item: HasRules }[] = [holder];",
    "const hook = () => ({ item: new Impl() });\nconst b: { item: HasRules } = hook();", "function find(): Holder | undefined { return holder; }\nconst b: { item: HasRules } | undefined = find();",
  ]) expect([use, [...new Set(messages(use))]]).toEqual([use, ["item.rules"]]);
  expect(messages("const outer = { inside: holder };\nconst b: { inside: { item: HasRules } } = outer;")).toEqual(["inside.item.rules"]);
  expect(messages("const list = { all: [new Impl()] };\nconst b: { all: HasRules[] } = list;")).toEqual(["all.rules"]);
  for (const use of ["const b: { item: Impl } = holder;", "const b: { name: string } = holder;", "const b: { item: { get rules(): string[] } } = holder;", "const { item } = holder;"]) {
    expect([use, messages(use)]).toEqual([use, []]);
  }
});

test("types that hold themselves are compared once", () => {
  const tree = "interface A { name: string; up: A | null; down: A[] }\ninterface B { name: string; up: B | null; down: B[] }\ndeclare const a: A;\n";
  expect(analyze(`${tree}const b: B = a;\n`)).toEqual([]);
});
