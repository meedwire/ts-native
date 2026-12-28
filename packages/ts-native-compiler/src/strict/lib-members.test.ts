import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "lib-members-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

const refused: [string, string][] = [
  ["const xs = [1]; console.log(xs.toLocaleString());", "Array.toLocaleString"],
  ["const xs = [1]; const { map } = xs; console.log(typeof map);", "Array.map só pode ser chamado direto"],
  ["const xs = [1]; const add = xs.push; console.log(typeof add);", "Array.push só pode ser chamado direto"],
  ["console.log([1].entries().next().done);", "ArrayIterator.next"],
  ["console.log(String(/\\p{Script=Latin}/u.test(\"a\")));", "\\p{Script=Latin}"],
  ["function f(a: (n: number) => number): number { return a.length; } console.log(f((n) => n));", "Function.length ainda não é suportado no modo TS Native Strong; use o nome da própria função"],
  ["let f = (a: number): number => a; f = (a) => a + 1; console.log(f.name);", "Function.name ainda não é suportado no modo TS Native Strong; use o nome da própria função"],
  ["function g(): void {} const f = g; console.log(f.name);", "Function.name"],
  ["const o = { m(): number { return 1; } }; console.log(o.m.name);", "Function.name"],
  ["const o = { a: 1 }; console.log(o.hasOwnProperty('a'));", "use Object.hasOwn"],
  ["const o = { a: 1 }; console.log(o.toString());", "use um template"],
  ["console.log(Object.defineProperty({ a: 1 }, 'a', { value: 2 }).a);", "Object.defineProperty ainda não é suportado"],
  ["console.log([1.5].map(Math.floor).length);", "Math.floor só pode ser chamado direto"],
  ["const { max } = Math; console.log(max(1, 2));", "Math.max só pode ser chamado direto"],
  ["console.log([{ a: 1 }].map(Object.keys).length);", "Object.keys só pode ser chamado direto"],
  ["console.log(/a/.exec('ba')?.input);", "RegExpExecArray.input"],
  ["const m = 'ba'.match(/a/); if (m) console.log(m['groups'] === undefined);", "RegExpMatchArray.groups"],
  ["console.log(/a/d.exec('ba')?.indices?.groups === undefined);", "RegExpIndicesArray.groups"],
  ["const m = /a/.exec('ba'); if (m) m.index = 3;", "do resultado de uma RegExp só podem ser lidos"],
  ["const m = /a/.exec('ba'); if (m) m['index']++;", "do resultado de uma RegExp só podem ser lidos"],
  ["function f(m: RegExpExecArray | { index: number }): number { return m.index; } console.log(f({ index: 1 }));", "separe os tipos antes de ler"],
];
for (const [body, message] of refused) test(`refused: ${body}`, () => expect(refusals(body).join("\n")).toContain(message));

const accepted = [
  "console.log(Math.floor(1.5), Math.PI, Math.sinh(1), Math.random() < 1, Math.max(...[1, 2]));",
  "const m = /a/d.exec('ba'); console.log(m?.index, m?.['index'], m?.indices?.[0]); if (m) { const { index, indices } = m; console.log(index, indices?.length); }",
  "function f(a: number, b = 1): number { return a + b; } const g = (): void => {}; console.log(f.name, f.length, g.name, g.length);",
  "class A {} const make = (k: typeof A): string => k.name; console.log(A.name, make(A), new A().constructor.name, TypeError.name);",
  "class Own { toString(): string { return 'mine'; } name = 'x'; length = 1; } const o = new Own(); console.log(o.toString(), o.name, o.length);",
  "const n = 5, b = n > 1; console.log(n.toFixed(1), n.valueOf(), b.toString(), b.valueOf(), /a/.toString());",
  "const o = Object.assign({ a: 1 }, { b: 2 }); console.log(Object.keys(o).length, Object.values(o)[0], Object.hasOwn(o, 'a'), Object.entries(o).length);",
  "const { length } = [1, 2]; for (const [i, x] of ['a'].entries()) console.log(i, x, length);",
  "function f(a: number): number { return a; } console.log(f.call(null, 1), f.apply(null, [1]), f.bind(null, 1)());",
];
for (const body of accepted) test(`accepted: ${body}`, () => expect(refusals(body)).toEqual([]));
