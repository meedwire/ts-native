import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "own-iterator-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const owner = "class B { [Symbol.iterator](): Iterator<string> { return { next: () => ({ value: undefined, done: true }) }; } }";

function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\n${owner}\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

test("the method, and its call on a value of the program, are taken", () =>
  expect(refusals("for (const x of new B()) console.log(x); console.log(new B()[Symbol.iterator]().next().done);")).toEqual([]));

for (const [what, body] of [
  ["an accessor", "class A { get [Symbol.iterator](): () => Iterator<string> { return () => new B()[Symbol.iterator](); } } console.log([...new A()].length);"],
  ["the method of a library list", "const list = [1, 2]; console.log(list[Symbol.iterator]().next().done);"],
  ["the symbol as a value", "const key = Symbol.iterator; console.log(typeof key);"],
  ["the method without its call", "const read = new B()[Symbol.iterator]; console.log(typeof read);"],
  ["the method of an open `Iterable`", "function open(xs: Iterable<string>): void { console.log(xs[Symbol.iterator]().next().done); } open(new B());"],
] as const) {
  test(`${what} is refused, with what to write`, () =>
    expect(refusals(body).filter((message) => message.includes("percorra os outros com `for...of`"))).toHaveLength(1));
}
