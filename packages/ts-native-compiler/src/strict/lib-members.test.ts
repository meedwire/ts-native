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
  ["const own = { a: 1 }.hasOwnProperty; console.log(typeof own);", "Object.hasOwnProperty só pode ser chamado direto"],
  ["const raw = String.raw; console.log(typeof raw);", "String.raw só existe como marca de um template"],
  ["console.log(String.raw({ raw: ['a', 'b'] }, 1));", "String.raw só existe como marca de um template"],
  ["const f = (): number => 1; console.log(Object.freeze(f)());", "Object.freeze de uma função ou classe não é suportado"],
  ["console.log(Object.freeze(new Uint8Array(2)).length);", "Object.freeze de uma lista de bytes"],
  ["console.log((1.5).toLocaleString());", "precisa do idioma"],
  ["console.log((1.5).toLocaleString('de-DE'));", "o idioma \"de-DE\" de `toLocaleString` não é suportado"],
  ["const l: string = 'pt'; console.log((1.5).toLocaleString(l));", "o idioma de `toLocaleString` precisa estar escrito na chamada"],
  ["console.log((1.5).toLocaleString('pt-BR', { style: 'currency' }));", "precisa de `currency`"],
  ["console.log((1.5).toLocaleString('pt-BR', { style: 'currency', currency: 'XAU' }));", "a moeda \"XAU\" de `toLocaleString` não é suportada"],
  ["console.log((1.5).toLocaleString('pt-BR', { notation: 'scientific' }));", "a opção `notation`"],
  ["const o = {}; console.log((1.5).toLocaleString('pt-BR', o));", "precisam estar escritas na chamada"],
  ["console.log(structuredClone({ a: { run: () => 1 } }).a.run());", "`a.run` é uma função"],
  ["class A { n = 1; } console.log(structuredClone([new A()]).length);", "é da classe `A`"],
  ["console.log(structuredClone(new Uint8Array(2)).length);", "use `.slice()`"],
  ["console.log(structuredClone(/a/).source);", "é `RegExp`"],
  ["console.log(structuredClone(new Error('x')).message);", "é `Error`"],
  ["function f<T>(v: T): T { return structuredClone(v); } console.log(f(1));", "tipo genérico `T`"],
  ["console.log(structuredClone({ get a(): number { return 1; } }).a);", "é calculado por um `get`"],
  ["console.log(typeof structuredClone(Symbol('a')));", "é um símbolo"],
  ["console.log([[1]].map(structuredClone).length);", "`structuredClone` como valor"],
  ["const o = { a: 1 }; console.log(o.toString());", "use um template"],
  ["const a = 12345678901234567890n; console.log(typeof a);", "O literal bigint `12345678901234567890n`"],
  ["console.log(typeof BigInt(12));", "`BigInt` não é suportado"],
  ["console.log(typeof BigInt.asIntN(8, BigInt(12)));", "`BigInt` não é suportado"],
  ["function f(a: bigint, b: bigint): boolean { return a < b; } console.log(typeof f);", "Conta ou comparação com `bigint`"],
  ["function f(a: bigint, b: bigint): boolean { return a === b; } console.log(typeof f);", "Conta ou comparação com `bigint`"],
  ["function f(a: bigint): bigint { return -a; } console.log(typeof f);", "Conta ou comparação com `bigint`"],
  ["import { Map } from 'native:map'; console.log(Object.freeze(new Map<string, number>()).size);", "use o tipo `ReadonlyMap`"],
  ["console.log(Object.create({ a: 1 }).a);", "Object.create só aceita `null`"],
  ["class A { n = 1; } const a: A = Object.create(A.prototype); console.log(a.n);", "Object.create só aceita `null`"],
  ["const o: { a: number } = Object.create(null); console.log(o.a);", "exige `a`"],
  ["class A {} console.log(Object.getPrototypeOf(A.prototype) === null);", "escreva a classe mãe pelo nome"],
  ["class A {} class B { n = 1; } console.log(typeof Object.setPrototypeOf(new B(), A.prototype));", "muda a classe de um objeto já criado"],
  ["console.log(typeof Object.setPrototypeOf({ a: 1 }, { b: 2 }));", "muda a classe de um objeto já criado"],
  ["console.log(typeof Object.setPrototypeOf([1], null));", "muda a classe de um objeto já criado"],
  ["const p = Object.prototype; console.log(typeof p);", "Object.prototype só pode ser comparado"],
  ["console.log(Object.defineProperty({ a: 1 }, 'a', { get: () => 2 }).a);", "com `get` não é suportado"],
  ["console.log(Object.defineProperty({ a: 1 }, 'b', { value: 2 }).a);", "não tem"],
  ["console.log(Object.defineProperty({ a: 1 }, 'a', { value: 'x' }).a);", "o valor é"],
  ["console.log(Object.defineProperty({ a: 1 }, 'a', { value: 2, writable: false }).a);", "`writable` diferente de `true`"],
  ["console.log(Object.defineProperty({ a: 1 }, 'a', { writable: true }).a);", "sem `value`"],
  ["const o: { a?: number } = {}; console.log(Object.defineProperty(o, 'a', { value: 2 }).a);", "pode ainda não existir"],
  ["const o: { readonly a: number } = { a: 1 }; console.log(Object.defineProperty(o, 'a', { value: 2 }).a);", "é `readonly`"],
  ["const k: string = 'a'; console.log(Object.defineProperty({ a: 1 }, k, { value: 2 }).a);", "só se sabe em execução"],
  ["console.log([1.5].map(Math.floor).length);", "Math.floor só pode ser chamado direto"],
  ["const { max } = Math; console.log(max(1, 2));", "Math.max só pode ser chamado direto"],
  ["console.log([{ a: 1 }].map(Object.keys).length);", "Object.keys só pode ser chamado direto"],
  ["console.log(/a/.exec('ba')?.input);", "RegExpExecArray.input"],
  ["const m = 'ba'.match(/a/); if (m) console.log(m['input'] === undefined);", "RegExpMatchArray.input"],
  ["const m = /(?<n>a)/.exec('ba'); if (m) m.groups = {};", "do resultado de uma RegExp só podem ser lidos"],
  ["const o = { cause: 1 }; console.log(new Error('x', o).message);", "cause"],
  ["class E extends Error { constructor(m: string, c: unknown) { super(m, { cause: c }); } } console.log(new E('x', 1).message);", "cause"],
  ["import { Map } from 'native:map'; const m = new Map<string, unknown>(); console.log(m.size);", "não permite V com `unknown`; escreva o tipo"],
  ["const any = Promise.any; console.log(typeof any);", "Promise.any só pode ser chamado direto"],
  ["console.log(/a/d.exec('ba')?.indices?.groups === undefined);", "RegExpIndicesArray.groups"],
  ["const m = /a/.exec('ba'); if (m) m.index = 3;", "do resultado de uma RegExp só podem ser lidos"],
  ["const m = /a/.exec('ba'); if (m) m['index']++;", "do resultado de uma RegExp só podem ser lidos"],
  ["function f(m: RegExpExecArray | { index: number }): number { return m.index; } console.log(f({ index: 1 }));", "separe os tipos antes de ler"],
];
for (const [body, message] of refused) test(`refused: ${body}`, () => expect(refusals(body).join("\n")).toContain(message));

const accepted = [
  "const m = /(?<n>a)/.exec('ba'); console.log(m?.groups?.n, m?.['groups']?.['n']); if (m) { const { groups } = m; console.log(groups?.n); }",
  "import { Map } from 'native:map'; const m = Map.groupBy([1, 2], (n) => n % 2 === 0 ? 'a' : 'b'); console.log(m.get('a')?.length);",
  "async function main(): Promise<void> { const { promise, resolve } = Promise.withResolvers<number>(); resolve(1); console.log(await Promise.any([promise, Promise.resolve(2)])); } void main();",
  "const cause = new Error('a'); console.log(new Error('x', { cause }).cause, new AggregateError([1], 'm', { cause: 2 }).cause);",
  "const o: Record<string, unknown> = Object.create(null); o['toString'] = 1; console.log(o['toString']);",
  "console.log(new Uint8Array(2).buffer.byteLength, new Uint8Array(2).buffer.slice(1).byteLength);",
  "type C = 'BRL' | 'USD'; const currency = 'BRL' as C; console.log((1.5).toLocaleString('pt-BR', { style: 'currency', currency }), (2).toLocaleString('en'));",
  "import { Map } from 'native:map'; import { Set } from 'native:set'; import { Date } from 'native:date'; interface N { next: N | null; at?: [string, Date][]; by: Map<{ id: number }, Set<string>>; is: Record<string, unknown> } const n: N = { next: null, by: new Map<{ id: number }, Set<string>>(), is: {} }; console.log(structuredClone(n).next);",
  "const o = Object.freeze({ a: 1, b: [1] }); console.log(o.hasOwnProperty('a'), Object.is(o, o), Object.prototype.hasOwnProperty.call(o, 'b'), String.raw`\\d${1}`);",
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
