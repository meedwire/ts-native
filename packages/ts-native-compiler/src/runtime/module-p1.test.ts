import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";
import { createCompilerSession } from "../index.ts";
import { prepareLocalModulesP1 } from "./module-p1.ts";

test("type-only named imports and re-exports do not enter the runtime module graph", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-type-only-graph-"));
  try {
    const entry = join(directory, "entry.ts");
    const types = join(directory, "types.ts");
    writeFileSync(types, "export interface Shape { size: number; }\nexport const runtimeValue = 7;\n");
    writeFileSync(entry, `import { type Shape } from "./types";
export { type Shape as PublicShape } from "./types";
const shape: Shape = { size: 1 };
console.log(shape.size);
`);
    const program = ts.createProgram([entry], {
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    expect(program.getSourceFile(types)).toBeDefined();
    const prepared = prepareLocalModulesP1(program, entry);
    expect(prepared.orderedSources.map((source) => source.fileName)).toEqual([entry]);
    expect(prepared.importAliasSourceByFile.has(entry)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("mixed type and value bindings retain their runtime dependency", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-mixed-type-graph-"));
  try {
    const entry = join(directory, "entry.ts");
    const dependency = join(directory, "dependency.ts");
    writeFileSync(dependency, "export interface Shape { size: number; }\nexport const runtimeValue = 7;\n");
    writeFileSync(entry, `import { type Shape, runtimeValue as value } from "./dependency";
const shape: Shape = { size: value };
console.log(shape.size);
`);
    const program = ts.createProgram([entry], {
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const prepared = prepareLocalModulesP1(program, entry);
    expect(prepared.orderedSources.map((source) => source.fileName)).toEqual([dependency, entry]);
    expect(prepared.importAliasSourceByFile.get(entry)).toBe("const value = runtimeValue;");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a name that is only a type leaves the import without the word `type`, and its module does not run", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-erased-names-"));
  try {
    const entry = join(directory, "entry.ts"), store = join(directory, "store.ts"), again = join(directory, "again.ts");
    writeFileSync(store, "export interface Shape { size: number }\nexport class Store { size = 1 }\nexport const one = 1;\nexport default Store;\n");
    writeFileSync(again, `export { Shape } from "./store";\nexport const two = 2;\n`);
    const modulesOf = (text: string): string[] => {
      writeFileSync(entry, text);
      const program = ts.createProgram([entry], { strict: true, noEmit: true, module: ts.ModuleKind.Preserve, moduleResolution: ts.ModuleResolutionKind.Bundler });
      const prepared = prepareLocalModulesP1(program, entry);
      return [...prepared.orderedSources.map((source) => source.fileName.slice(directory.length + 1, -3)), prepared.importAliasSourceByFile.get(entry) ?? ""];
    };
    expect(modulesOf(`import { Shape } from "./store";\nexport const a: Shape = { size: 1 };\n`)).toEqual(["entry", ""]);
    expect(modulesOf(`import { Shape as Form, one as first } from "./store";\nexport const a: Form = { size: first };\n`)).toEqual(["store", "entry", "const first = one;"]);
    // Through a module that gives it again, which does not take the first one in either.
    expect(modulesOf(`import { Shape, two } from "./again";\nexport const a: Shape = { size: two };\n`)).toEqual(["again", "entry", ""]);
    // A class that is only written in types.
    expect(modulesOf(`import Main, { Store } from "./store";\nexport const sizeOf = (a: Store, b: Main, c: typeof Store): number => a.size + b.size + c.length;\n`)).toEqual(["entry", ""]);
    expect(modulesOf(`import * as All from "./store";\nexport const a: All.Shape = { size: 1 };\n`)).toEqual(["entry", ""]);
    expect(modulesOf(`import { Store } from "./store";\nexport class Own implements Store { size = 2 }\n`)).toEqual(["entry", ""]);
    // It is used, given to others, or there for what the module does.
    expect(modulesOf(`import { Store } from "./store";\nexport class Own extends Store {}\n`)).toEqual(["store", "entry", ""]);
    expect(modulesOf(`import { Store } from "./store";\nexport { Store };\n`)).toEqual(["store", "entry", ""]);
    expect(modulesOf(`import { one } from "./store";\nexport const a = 1;\n`)).toEqual(["store", "entry", ""]);
    expect(modulesOf(`import "./store";\nimport { Shape } from "./store";\nexport const a: Shape = { size: 1 };\n`)).toEqual(["store", "entry", ""]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60000);

test("side-effect imports retain their runtime dependency", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-side-effect-graph-"));
  try {
    const entry = join(directory, "entry.ts");
    const dependency = join(directory, "dependency.ts");
    writeFileSync(dependency, "console.log('dependency');\n");
    writeFileSync(entry, 'import "./dependency";\n');
    const program = ts.createProgram([entry], {
      strict: true,
      noEmit: true,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const prepared = prepareLocalModulesP1(program, entry);
    expect(prepared.orderedSources.map((source) => source.fileName)).toEqual([dependency, entry]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the Fragment of JSX is the one of its runtime, next to a class with that name", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-jsx-names-"));
  try {
    const files: Record<string, string> = {
      "node_modules/some-ui/package.json": `{ "name": "some-ui", "exports": { "./jsx-runtime": "./jsx-runtime.ts" } }`,
      "node_modules/some-ui/jsx-runtime.ts": `
        type Made = { children?: Child } | null;
        type Child = string | string[];
        const text = (own: Made): string => { const all = own?.children; return all === undefined ? "" : typeof all === "string" ? all : all.join("+"); };
        export function Fragment(own: Made): string { return "(" + text(own) + ")"; }
        export function jsx(type: string | typeof Fragment, own: Made): string { return typeof type === "string" ? type + text(own) : type(own); }
        export function jsxs(type: string | typeof Fragment, own: Made): string { return jsx(type, own); }
        declare global { namespace JSX { type Element = string; interface ElementChildrenAttribute { children: Child } interface IntrinsicElements { b: { children?: Child } } } }`,
      "tsconfig.json": `{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "some-ui" } }`,
      "system.ts": `export class Fragment { at = 7; }`,
      "own.tsx": `import { Fragment, jsx, jsxs } from "some-ui/jsx-runtime";\nexport const own = (): string => <><b>1</b><b>2</b></>;`,
      "given.tsx": `export const given = (): string => <><b>3</b><b>4</b></>;`,
      "main.ts": `import { console } from "native:console";\nimport { Fragment } from "./system.ts";\nimport { own } from "./own.tsx";\nimport { given } from "./given.tsx";\nconsole.log(own(), given(), new Fragment().at);`,
    };
    for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text); }
    const exe = join(dir, "main");
    const made = spawnSync("bun", ["cli.ts", "compile", join(dir, "main.ts"), "-o", exe], { cwd: resolve(import.meta.dir, "../../../.."), encoding: "utf8", timeout: 60000 });
    expect(made.status, made.stdout + made.stderr).toBe(0);
    expect(spawnSync(exe, { encoding: "utf8" }).stdout.trim()).toBe("(b1+b2) (b3+b4) 7");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);

test("a value of a package that has no TypeScript code is an error, and its types are not", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ntsc-declared-package-")));
  try {
    const files: Record<string, string> = {
      "package.json": `{ "name": "app" }`,
      "node_modules/@some/typed/package.json": `{ "name": "@some/typed", "type": "module", "exports": { "./sub": { "types": "./sub.d.ts", "default": "./sub.js" } } }`,
      "node_modules/@some/typed/sub.d.ts": "export interface Shape { size: number; }\nexport declare class Box { size: number; }\nexport declare function twice(value: number): number;\n",
      "node_modules/@some/typed/sub.js": "export class Box { size = 1; }\nexport function twice(value) { return value * 2; }\n",
      "node_modules/untyped/package.json": `{ "name": "untyped", "type": "module", "main": "./index.js" }`,
      "node_modules/untyped/index.js": "export const one = 1;\n",
      "declared.d.ts": "export declare const here: number;\n",
      "types.ts": `import { console } from "native:console";\nimport type { Box } from "@some/typed/sub";\nimport { type Shape } from "@some/typed/sub";\nexport { type Shape } from "@some/typed/sub";\nconst shape: Shape = { size: 1 }, box: Box = shape;\nconsole.log(box.size);\n`,
      "words.ts": `import { console } from "native:console";\nimport { Box, Shape } from "@some/typed/sub";\nexport { Shape } from "@some/typed/sub";\nconst shape: Shape = { size: 1 }, box: Box = shape;\nconsole.log(box.size);\n`,
      "value.ts": `import { twice } from "@some/typed/sub";\nexport const four = twice(2);\n`,
      "effect.ts": `import "@some/typed/sub";\n`,
      "again.ts": `export { twice } from "@some/typed/sub";\n`,
      "untyped.ts": `import { one } from "untyped";\nexport const two = one + one;\n`,
      "local.ts": `import { here } from "./declared";\nexport const there = here;\n`,
    };
    for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text); }
    const session = createCompilerSession();
    const errorsOf = (name: string): string[] => session.compileToAssembly({ entry: join(dir, name), diagnosticsOnly: true })
      .diagnostics.filter((one) => one.severity === "error").map((one) => one.message.replaceAll(`${dir}/`, ""));
    expect(errorsOf("types.ts")).toEqual([]);
    expect(errorsOf("words.ts")).toEqual([]);
    const declared = `só tem declarações de tipo para o compilador (node_modules/@some/typed/sub.d.ts)`;
    for (const name of ["value.ts", "effect.ts", "again.ts"]) {
      const [error, ...more] = errorsOf(name);
      expect(more).toEqual([]);
      expect(error).toStartWith(`[module] o pacote "@some/typed" ${declared}`);
      expect(error).toContain(`"@some/typed/sub" (${name}:1:1)`);
    }
    expect(errorsOf("untyped.ts")[0]).toStartWith(`[module] o pacote "untyped" é JavaScript (node_modules/untyped/index.js)`);
    expect(errorsOf("local.ts")[0]).toStartWith(`[module] o módulo "./declared" só tem declarações de tipo para o compilador (declared.d.ts)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);

test("the object of an import * that a module only exports is there when somebody imports it", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-namespace-default-"));
  try {
    const entry = join(directory, "entry.ts"), all = join(directory, "all.ts"), library = join(directory, "library.ts");
    writeFileSync(all, "export function one() { return 1; }\nexport function two() { return 2; }\n");
    writeFileSync(library, `import * as All from "./all";\nexport { one, two } from "./all";\nexport { All as Named };\nexport default All;\n`);
    const made = (text: string, unusedToo = false): boolean => {
      writeFileSync(entry, text);
      const program = ts.createProgram([entry], { strict: true, noEmit: true, module: ts.ModuleKind.Preserve, moduleResolution: ts.ModuleResolutionKind.Bundler });
      return prepareLocalModulesP1(program, entry, unusedToo).importAliasSourceByFile.has(library);
    };
    expect(made(`import { one } from "./library";\nconsole.log(one());\n`)).toBe(false);
    // A program that changes while it runs may import it later.
    expect(made(`import { one } from "./library";\nconsole.log(one());\n`, true)).toBe(true);
    expect(made(`import Library from "./library";\nconsole.log(Library.one());\n`)).toBe(true);
    expect(made(`import { default as Library } from "./library";\nconsole.log(Library.one());\n`)).toBe(true);
    expect(made(`import { Named } from "./library";\nconsole.log(Named.one());\n`)).toBe(true);
    expect(made(`import * as Whole from "./library";\nconsole.log(Whole.default.one());\n`)).toBe(true);
    // Named only in the types.
    writeFileSync(all, "export function one() { return 1; }\nexport function two() { return 2; }\nexport interface Shape { side: number }\n");
    expect(made(`import Library, { one } from "./library";\nconst shape: Library.Shape = { side: one() };\nconsole.log(shape.side);\n`)).toBe(false);
    expect(made(`import { Named, one } from "./library";\nconst shape: Named.Shape = { side: one() };\nconsole.log(shape.side);\n`)).toBe(false);
    expect(made(`import Library from "./library";\nconst shape: Library.Shape = { side: Library.one() };\nconsole.log(shape.side);\n`)).toBe(true);
    // It is used where it is.
    writeFileSync(library, `import * as All from "./all";\nexport { one } from "./all";\nexport const three = All.one() + All.two();\nexport default All;\n`);
    expect(made(`import { one } from "./library";\nconsole.log(one());\n`)).toBe(true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60000);
