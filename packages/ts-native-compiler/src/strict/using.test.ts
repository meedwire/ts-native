import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "using-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const held = `class R { a = 1; [Symbol.dispose](): void { console.log("free"); } }
class L { [Symbol.asyncDispose](): Promise<void> { return Promise.resolve(); } }
const made = () => ({ a: 1, [Symbol.dispose](): void { console.log("free"); } });
function* count(): Generator<number> { yield 1; }`;

function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\n${held}\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

for (const [what, body] of [
  ["in a block, a function, a loop and with `null`", "{ using r = new R(); console.log(r.a); } function f(): void { using r = null; for (using x of [new R()]) console.log(x.a); } f();"],
  ["`await using` of both", "async function f(): Promise<void> { await using a = new R(), b = new L(); console.log(a.a, b instanceof L); } void f();"],
  ["the call of the method", "new R()[Symbol.dispose](); made()[Symbol.dispose]();"],
  ["a `Disposable` as a parameter", "function f(held: Disposable): void { using r = held; } f(new R()); f(made());"],
  ["a copy of what has no such method, and of an instance", "const r = new R(), plain = { b: 2 }; console.log({ ...plain }.b, { ...r }.a, Object.assign({ c: 1 }, plain).b);"],
] as const) test(`${what} compiles`, () => expect(refusals(body)).toEqual([]));

for (const [what, body, says] of [
  ["`using` at the top of a module", "using r = new R(); console.log(r.a);", "ponha em um bloco"],
  ["`using` in a clause of a `switch`", "switch (1 as number) { case 1: using r = new R(); console.log(r.a); }", "ponha em um bloco"],
  ["`using` in the header of a `for`", "for (using r = new R(); ;) { console.log(r.a); break; }", "declare antes do laço"],
  ["a generator in a `using`", "{ using g = count(); console.log(g.next().done); }", "chame o `return()` dele"],
  ["a generator given as a `Disposable`", "function f(held: Disposable): void { using r = held; } f(count());", "chame o `return()` dele"],
  ["`Symbol.dispose` as a value", "const key = Symbol.dispose; console.log(typeof key);", "só valem em `[Symbol.dispose]() { … }`"],
  ["the method without its call", "const free = new R()[Symbol.dispose]; console.log(typeof free);", "só valem em `[Symbol.dispose]() { … }`"],
  ["a `DisposableStack`", "{ using all = new DisposableStack(); console.log(all.disposed); }", "declare um `using` para cada recurso"],
  ["a copy of a literal that has the method", "console.log({ ...made() }.a);", "ainda não leva esse método"],
  ["`Object.assign` from one", "console.log(Object.assign({ b: 1 }, made()).a);", "ainda não leva esse método"],
  ["the rest of one", "const { a, ...rest } = made(); console.log(a, Object.keys(rest).length);", "ainda não leva esse método"],
  ["a copy of a `Disposable`", "function f(held: Disposable): void { console.log(Object.keys({ ...held }).length); } f(made());", "ainda não leva esse método"],
] as const) test(`${what} is refused, with what to write`, () => expect(refusals(body).filter((message) => message.includes(says)).length).toBeGreaterThan(0));
