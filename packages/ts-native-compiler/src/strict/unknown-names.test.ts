import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "unknown-names-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function said(body: string): string {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message).join("\n");
}

const cases: [string, string][] = [
  ["console.log(typeof Temporal.Now);", "`Temporal` não é suportado no ts-native; use `Date`"],
  ["console.log(typeof new Intl.Segmenter('pt-BR'));", "`Intl.Segmenter` não é suportado no ts-native; há `Intl.NumberFormat`"],
  ["console.log(typeof WebAssembly);", "`WebAssembly` não é suportado no ts-native"],
  ["localStorage.setItem('a', 'b');", "`localStorage` não é suportado no ts-native; num app, ponha `native-app` nas dependências do package.json"],
  ["indexedDB.open('a');", "`indexedDB` não é suportado no ts-native; guarde num arquivo"],
  ["const fs = require('fs'); console.log(typeof fs);", "use `import` no topo do arquivo"],
  ["console.log(import.meta.url);", "`import.meta.url` não é suportado no ts-native"],
  ["console.log(btoa('a'));", "import { btoa } from \"native:buffer\""],
  ["console.log(crypto.randomUUID());", "import { crypto } from \"native:crypto\""],
  ["import { Date } from 'native:date'; console.log(new Date(0).toJSON('a'));", "Date.toJSON com argumentos ainda não é suportado"],
  ["import { Set } from 'native:set'; const a: ReadonlySet<number> = new Set<number>([1]); console.log(a.union(a).size);", "`new Set<T>([...a, ...b])`"],
  ["console.log(RegExp.escape('a'));", "RegExp.escape ainda não é suportado"],
  ["console.log(typeof HTMLElement);", "`HTMLElement` não existe no ts-native: é um nome do navegador"],
  ["import { readFileSync } from 'node:fs'; console.log(typeof readFileSync);", "use \"native:fs\""],
  ["import { x } from 'node:cluster'; console.log(typeof x);", "este módulo do Node não existe no ts-native"],
  ["const wait: NodeJS.Timeout | null = null; console.log(wait);", "`ReturnType<typeof setTimeout>`"],
];
for (const [body, message] of cases) test(`explained: ${body}`, () => expect(said(body)).toContain(message));

// A name that exists nowhere, or one that the program declares: the text of TypeScript is right.
const own: [string, string][] = [
  ["console.log(naoExiste);", "Cannot find name 'naoExiste'"],
  ["const o = { a: 1 }; console.log(o.b);", "Property 'b' does not exist"],
  ["class Map2 { a = 1; } console.log(new Map2().union);", "Property 'union' does not exist"],
  ["interface Date2 { a: number } const crypto: Date2 = { a: 1 }; console.log(crypto.subtle);", "Property 'subtle' does not exist"],
];
for (const [body, message] of own) test(`of TypeScript: ${body}`, () => expect(said(body)).toContain(message));

// `getMessageText` of TypeScript says one thing; ours takes its place, not a second line.
test("one message for one error", () => expect(said("console.log(typeof Temporal.Now);").split("\n").length).toBe(1));
