import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { isPrivateKey, writtenKey } from "../ir/private-key.ts";
import { memberNameKey } from "../parser/private-name.ts";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "static-private-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

const owner = "class A { static #n = 1; static read(): number { return this.#n; } } console.log(A.read());";

test("a static #name by `this` is taken while no class extends the owner", () => expect(refusals(owner)).toEqual([]));

test("and refused, with what to write, when one does", () => {
  const found = refusals(`${owner} class B extends A {} console.log(B.read());`);
  expect(found).toHaveLength(1);
  expect(found[0]).toContain("escreva `A.#n`");
});

test("by the name of the class it is always the owner's", () =>
  expect(refusals("class A { static #n = 1; static read(): number { return A.#n; } } class B extends A {} console.log(B.read());")).toEqual([]));

/** The keys of the private names of a source, in the order they are written. */
function keysOf(path: string, text: string): string[] {
  const keys: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPrivateIdentifier(node)) keys.push(memberNameKey(node));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return keys;
}

test("the key is of the class that declares the name, and does not depend on the folder of the build or on the rest of the text", () => {
  const text = "class A { #x = 1; get(): number { return this.#x; } } class B extends A { #x = 2; get(): number { return this.#x; } }";
  const [first, firstRead, second, secondRead] = keysOf("/one/a.ts", text);
  expect(firstRead).toBe(first!);
  expect(secondRead).toBe(second!);
  expect(second).not.toBe(first!);
  expect(keysOf("/two/src/x/y/a.ts", `const more = 1; ${text}`)[0]).toBe(keysOf("/one/src/x/y/a.ts", text)[0]!);
  expect(keysOf("/one/src/x/b.ts", text)[0]).not.toBe(first!);
  expect(isPrivateKey(first!)).toBe(true);
  expect(isPrivateKey("#x")).toBe(false);
  expect(writtenKey(first!)).toBe("#x");
});
