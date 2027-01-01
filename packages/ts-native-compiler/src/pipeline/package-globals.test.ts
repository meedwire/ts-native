import { expect, test } from "bun:test";
import ts from "typescript";
import { createGlobalImporter, writtenGlobal } from "./package-globals.ts";

const files: Record<string, string> = {
  "/app/package.json": `{ "dependencies": { "some-web": "*", "plain": "*" } }`,
  "/none/package.json": `{ "dependencies": { "plain": "*" } }`,
  "/web/package.json": `{ "nativeCompiler": { "globals": { "Channel": "./src/channel.ts", "navigator.locks": "./src/locks.ts", "navigator.worker": "./src/worker.ts", "self": "./src/scope.ts", "Scope": "./src/scope.ts" } } }`,
  "/plain/package.json": `{}`,
};
const read = (path: string): string | undefined => files[path];
const importer = createGlobalImporter(read, (name) => ({ "some-web": "/web", plain: "/plain" })[name]);
/** What the compiler reads after the text of the file. */
const added = (text: string, path = "/app/src/a.ts"): string[] => {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true), made = importer(source);
  expect(made.text.length === text.length || made.text[text.length] === "\n").toBe(true);
  return made === source ? [] : made.text.slice(text.length).trim().split("\n");
};

test("a file that names a global of a package it depends on gets its import, after the last line", () => {
  expect(added(`const c = new Channel("a");`)).toEqual([`import { Channel } from "/web/src/channel.ts";`]);
  expect(added(`export function f(scope: Scope): void {}`)).toEqual([`import { Scope } from "/web/src/scope.ts";`]);
  // With no dependency the file stays as it is, and the compiler says that the name is not there, as before.
  expect(added(`const c = new Channel("a"), l = navigator.locks;`, "/none/a.ts")).toEqual([]);
  expect(added(`const c = new Channel("a");`, "/web/src/own.ts")).toEqual([]);
});

test("an object has only the members that the file names", () => {
  const of = (members: string): string[] => [`import { navigator } from "/web/.native-globals/navigator/${members}.ts";`];
  expect(added(`navigator.locks.request();`)).toEqual(of("locks"));
  expect(added(`if ("worker" in navigator) navigator.locks.request();`)).toEqual(of("locks+worker"));
  expect(added(`show(navigator);`)).toEqual(of("locks+worker"));
  expect(added(`navigator.clipboard.read();`)).toEqual([]);
  expect(writtenGlobal("/web/.native-globals/navigator/locks+worker.ts", read)).toBe(
    `import { locks } from "/web/src/locks.ts";\nimport { worker } from "/web/src/worker.ts";\nexport const navigator = { locks, worker };\n`);
  expect(writtenGlobal("/web/.native-globals/navigator/locks.macos.ts", read)).toBeUndefined();
});

test("a word that is not the global brings nothing", () => {
  for (const text of [
    `import { navigator } from "./own.ts"; navigator.locks;`,
    `const { self, Channel: other } = all; self.go(other);`,
    `function go(navigator: Way): void { navigator.locks; }`,
    `for (const self of all) self.go();`,
    `const a = { self: 1 }, b = a.self;`,
    `class A { self = 1; navigator(): void {} }`,
    `interface Channel { a: number } export const c: Channel = { a: 1 };`,
  ]) expect(added(text)).toEqual([]);
  expect(added(`const a = { self };`)).toEqual([`import { self } from "/web/src/scope.ts";`]);
});

test("what a file of the web declares of the global gives its place to the one of the package", () => {
  const text = `/// <reference lib="webworker" />\ndeclare const self: Scope;\nself.go();`;
  const made = importer(ts.createSourceFile("/app/src/a.ts", text, ts.ScriptTarget.ESNext, true));
  expect(made.libReferenceDirectives).toHaveLength(0);
  expect(made.text.split("\n").map((line) => line.trim())).toEqual(["", "", "self.go();", `import { self } from "/web/src/scope.ts";`, ""]);
  expect(made.text.indexOf("self.go")).toBe(text.indexOf("self.go"));
});

test("the address of a file of the program is its path in the package, and the file is in the program", () => {
  const text = `const at = new URL("./sw.ts", import.meta.url), after = 1;`, made = importer(ts.createSourceFile("/app/src/a.ts", text, ts.ScriptTarget.ESNext, true));
  expect(made.text.split("\n")).toEqual([
    `const at = new URL("./sw.ts", __ntsc_file_url), after = 1;`, `import { __ntsc_file_url } from "/app/.native-globals/url/src/a.ts.ts";`, `import "./sw.ts";`, "",
  ]);
  expect(writtenGlobal("/app/.native-globals/url/src/a.ts.ts", read)).toBe(`export const __ntsc_file_url = "app:///src/a.ts";\n`);
  expect(writtenGlobal("/app/.native-globals/url/src/a.ts.macos.ts", read)).toBeUndefined();
  // Any other use is refused as before: there is no file to read in a program.
  expect(added(`console.log(import.meta.url, new URL("./photo.png", import.meta.url));`)).toEqual([]);
});
