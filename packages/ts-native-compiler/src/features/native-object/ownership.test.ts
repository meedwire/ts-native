import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "bun:test";
import { dlopen, FFIType } from "bun:ffi";
import ts from "typescript";
import { NATIVE_OBJECT_SOURCE, planNativeObjects } from "./index.ts";

const ROOT = resolve(import.meta.dir, "../../../../..");
const HEADER = `import { NativeObject } from ${JSON.stringify(NATIVE_OBJECT_SOURCE)};
class Thing extends NativeObject {
  static shared(): Thing { return new Thing(0); }
  get next(): Thing { return new Thing(this.nativeReference); }
  touch(): number { return 1; }
}
`;

/** The expressions of the program that some scope gives back, and the ones that nobody but the collector does. */
function plan(code: string): { held: string[]; escaped: string[] } {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-ownership-"));
  try {
    const file = join(directory, "main.ts");
    writeFileSync(file, HEADER + code);
    const program = ts.createProgram([file], { strict: true, noEmit: true, allowImportingTsExtensions: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: [] });
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    const found = planNativeObjects(program, sources, true);
    if (found === undefined) throw new Error("no plan");
    const text = (nodes: Iterable<ts.Node>): string[] => [...nodes].filter((node) => node.getSourceFile().fileName === file).map((node) => node.getText());
    return { held: text(found.holds.keys()), escaped: text(found.escapes) };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test("what is only used belongs to the scope that made it", () => {
  expect(plan("function f(): number { const a = Thing.shared(); return a.next.touch(); }")).toEqual({ held: ["Thing.shared()", "a.next"], escaped: [] });
  expect(plan("function use(a: Thing): number { return a.touch(); }\nfunction f(): number { return use(Thing.shared()); }")).toEqual({ held: ["Thing.shared()"], escaped: [] });
  expect(plan("for (let i = 0; i < 3; i += 1) Thing.shared().touch();")).toEqual({ held: ["Thing.shared()"], escaped: [] });
}, 60000);

test("what may outlive its scope does not", () => {
  const escapes = (code: string): void => { expect(plan(code)).toEqual({ held: [], escaped: ["Thing.shared()"] }); };
  escapes("const kept = Thing.shared();");
  escapes("function f(): Thing { return Thing.shared(); }");
  escapes("function f(): Thing[] { return [Thing.shared()]; }");
  escapes("class Owner { thing: Thing = Thing.shared(); }");
  escapes("function f(): () => number { const a = Thing.shared(); return () => a.touch(); }");
  escapes("let kept: Thing | null = null;\nfunction keep(a: Thing): void { kept = a; }\nfunction f(): void { keep(Thing.shared()); }");
  escapes("function* f(): Generator<number> { const a = Thing.shared(); yield a.touch(); }");
}, 60000);

test("a program without the class has no plan", () => {
  expect(planNativeObjects(ts.createProgram([], {}), [], true)).toBeUndefined();
});

test.skipIf(process.platform !== "darwin")("the collector gives back what no scope owns, 100,000 times in each case", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-native-object-"));
  try {
    const library = join(directory, "kept.dylib");
    const compiled = spawnSync("bun", ["cli.ts", "compile", "fixtures/checks/native-object/native_object_kept.ts", "-o", library, "-O2", "--artifact=shared", "--platform=darwin", "--format=macho"], { cwd: ROOT, encoding: "utf8" });
    expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
    const probe = dlopen(library, { main: { args: [], returns: FFIType.i32 }, native_object_kept_result: { args: [], returns: FFIType.i32 } });
    probe.symbols.main();
    expect(probe.symbols.native_object_kept_result()).toBe(0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 120000);
