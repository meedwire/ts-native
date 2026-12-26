import { expect, test } from "bun:test";
import ts from "typescript";
import { collectTsNativeStrongDiagnostics } from "./native-strong.ts";

/** Strict diagnostics of an in-memory program: `main.ts` plus the given virtual files. */
function diagnose(main: string, files: Record<string, string> = {}): string[] {
  const virtual = new Map<string, string>([["/virtual/main.ts", main], ...Object.entries(files).map(([name, text]): [string, string] => [`/virtual/${name}`, text])]);
  const options: ts.CompilerOptions = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const base = ts.createCompilerHost(options);
  const program = ts.createProgram({
    rootNames: ["/virtual/main.ts"],
    options,
    host: {
      ...base,
      fileExists: (path) => virtual.has(path) || base.fileExists(path),
      readFile: (path) => virtual.get(path) ?? base.readFile(path),
      getSourceFile: (path, languageVersion) => {
        const text = virtual.get(path);
        return text === undefined ? base.getSourceFile(path, languageVersion) : ts.createSourceFile(path, text, languageVersion, true);
      },
    },
  });
  const sources = program.getSourceFiles().filter((source) => source.fileName === "/virtual/main.ts");
  return collectTsNativeStrongDiagnostics({ program, sources });
}

// The shape of `native:https`: a class re-exposed as a property of an object typed `{ Agent: typeof Agent }`.
const HOLDER = "declare class Agent { constructor(options?: number); }\ndeclare const holder: { Agent: typeof Agent; make(): number; build: new () => object };\n";

test("a class called without new is rejected, local or reached through a member, even under @ts-expect-error", () => {
  expect(diagnose("class C { x = 1; }\nconst c = C();\n").some((message) => message.includes('classe "C" deve ser instanciada com `new C(...)`'))).toBe(true);
  const member = diagnose(`${HOLDER}// @ts-expect-error: called without new\nconst a = holder.Agent();\n`);
  expect(member.some((message) => message.includes('classe "holder.Agent" deve ser instanciada com `new holder.Agent(...)`'))).toBe(true);
}, 30_000);

test("new on a class, and a call of a plain function member, are fine", () => {
  const found = diagnose(`${HOLDER}const a = new holder.Agent(1);\nconst n = holder.make();\nconst b = new holder.build();\n`);
  expect(found.filter((message) => message.includes("deve ser instanciada"))).toEqual([]);
}, 30_000);

test("wrapper objects and the lib globals the runtime lacks are compile errors with a clear message", () => {
  const wrapper = diagnose('const s = new String("x");\nconst n = new Number(1);\nconst b = new Boolean(true);\n');
  expect(wrapper.filter((message) => message.includes("objeto-wrapper")).length).toBe(3);
  const unsupported = diagnose("const w = new WeakMap<object, number>();\nconst p = new Proxy({}, {});\nconst r = Reflect.has({}, 'a');\nconst f = new WeakRef({});\n");
  expect(unsupported.filter((message) => message.includes("não é suportado no ts-native")).length).toBe(4);
}, 30_000);

test("the conversion functions, a user symbol with the same name, and a type-only use are fine", () => {
  const found = diagnose('export {};\nconst a = String(1) + Number("2") + Boolean(0);\nclass Proxy { x = 1; }\nconst p = new Proxy();\nlet w: WeakMap<object, number> | undefined;\n');
  expect(found.filter((message) => message.includes("objeto-wrapper") || message.includes("não é suportado"))).toEqual([]);
}, 30_000);
