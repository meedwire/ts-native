import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const dir = mkdtempSync(join(tmpdir(), "intl-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function said(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

const refused: [string, string][] = [
  ["console.log(new Intl.NumberFormat('de-DE').format(1));", "o idioma \"de-DE\" de `Intl.NumberFormat` não é suportado no ts-native; há \"pt-BR\""],
  ["const l: string = 'pt'; console.log(new Intl.NumberFormat(l).format(1));", "precisa estar escrito na chamada"],
  ["console.log(new Intl.NumberFormat().format(1));", "usa o do sistema entre os que o programa cita, e este não cita nenhum"],
  ["console.log(new Intl.NumberFormat('pt-BR', { style: 'unit', unit: 'liter' }).format(1));", "a opção `unit` de `Intl.NumberFormat` não é suportada"],
  ["console.log(new Intl.NumberFormat('pt-BR', { notation: 'scientific' }).format(1));", "a opção `notation` de `Intl.NumberFormat` precisa ser \"standard\", \"compact\""],
  ["console.log(new Intl.NumberFormat('pt-BR', { style: 'percent', notation: 'compact' }).format(1));", "use um dos dois"],
  ["const o = { style: 'percent' } as const; console.log(new Intl.NumberFormat('pt-BR', o).format(1));", "precisam estar escritas na chamada"],
  ["console.log(new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'COP' }).format(1));", "a moeda \"COP\" de `Intl.NumberFormat` não é suportada"],
  ["console.log(new Intl.NumberFormat('pt-BR').resolvedOptions().locale);", "NumberFormat.resolvedOptions ainda não é suportado"],
  ["console.log(new Intl.NumberFormat('pt-BR').formatRange(1, 2));", "NumberFormat.formatRange ainda não é suportado"],
  ["console.log(Intl.NumberFormat.supportedLocalesOf('pt-BR').length);", "supportedLocalesOf ainda não é suportado"],
  ["console.log(new Intl.NumberFormat('pt-BR').format('12'));", "converta antes com `Number(texto)`"],
  ["const { format } = new Intl.NumberFormat('pt-BR'); console.log(format(1));", "leia pelo nome: `const format = moeda.format`"],
  ["const make = Intl.NumberFormat; console.log(typeof make);", "`Intl.NumberFormat` como valor não é suportado"],
  ["console.log(typeof Intl);", "`Intl` como valor não é suportado"],
  ["console.log(typeof new Intl.Segmenter('pt-BR'));", "`Intl.Segmenter` não é suportado no ts-native; há `Intl.NumberFormat`"],
  ["console.log(new Intl.DateTimeFormat('de-DE').format(1));", "o idioma \"de-DE\" de `Intl.DateTimeFormat` não é suportado no ts-native; há \"pt-BR\""],
  ["console.log(new Intl.DateTimeFormat('pt-BR', { timeZoneName: 'short' }).format(1));", "a opção `timeZoneName` de `Intl.DateTimeFormat` não é suportada"],
  ["console.log(new Intl.DateTimeFormat('pt-BR', { hourCycle: 'h23' }).format(1));", "use `hour12: false`"],
  ["console.log(new Intl.DateTimeFormat('pt-BR', { timeStyle: 'full' }).format(1));", "leva o nome do fuso"],
  ["console.log(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', hour: 'numeric' }).format(1));", "escolha um dos dois jeitos"],
  ["console.log(new Intl.DateTimeFormat('pt-BR', { month: 'curto' }).format(1));", "\"curto\""],
  ["console.log(new Intl.DateTimeFormat('pt-BR').resolvedOptions().timeZone);", "DateTimeFormat.resolvedOptions ainda não é suportado"],
  ["import { Date } from 'native:date'; console.log(new Date(0).toLocaleDateString('pt-BR', { timeStyle: 'short' }));", "use `toLocaleString`"],
  ["console.log(new Intl.PluralRules('pt-BR', { minimumFractionDigits: 2 }).select(1));", "a opção `minimumFractionDigits` de `Intl.PluralRules` não é suportada"],
  ["console.log(new Intl.PluralRules('de').select(1));", "o idioma \"de\" de `Intl.PluralRules` não é suportado no ts-native; há \"pt-BR\""],
  ["console.log(new Intl.PluralRules('pt-BR').resolvedOptions().locale);", "PluralRules.resolvedOptions ainda não é suportado"],
  ["console.log(new Intl.RelativeTimeFormat('pt-BR', { numeric: 'sempre' }).format(1, 'day'));", "\"sempre\""],
  ["console.log(new Intl.RelativeTimeFormat('pt-BR').format(1, 'dia'));", "\"dia\""],
  ["const one = new Intl.RelativeTimeFormat('pt-BR'); const f = one.format; console.log(f(1, 'day'));", "RelativeTimeFormat.format"],
  ["console.log(new Intl.ListFormat('pt-BR').format(new Set(['a'])));", "escreva `[...valores]`"],
  ["console.log(new Intl.ListFormat('pt-BR').format('abc'));", "escreva `[...valores]`"],
  ["console.log(typeof new Intl.DurationFormat('pt-BR'));", "`Intl.DurationFormat` não é suportado no ts-native; há `Intl.NumberFormat`"],
  ["console.log(new Intl.Locale('pt-BR').language);", "`Intl.Locale` não é suportado no ts-native; há `Intl.NumberFormat`"],
  ["console.log(new Intl.Collator('pt-BR', { caseFirst: 'upper' }).compare('a', 'A'));", "a opção `caseFirst` de `Intl.Collator` ainda não é suportada; há `sensitivity` e `numeric`"],
  ["const s: 'base' | 'accent' = 'base'; console.log(new Intl.Collator('pt-BR', { sensitivity: s }).compare('a', 'A'));", "a opção `sensitivity` de `Intl.Collator` precisa ser `\"base\"`"],
  ["console.log(new Intl.Collator('sv').compare('a', 'b'));", "o idioma \"sv\" de `Intl.Collator` não é suportado no ts-native; há \"pt-BR\""],
  ["console.log(new Intl.Collator('pt-BR').resolvedOptions().locale);", "Collator.resolvedOptions ainda não é suportado"],
  ["const l: 'es' | 'pt-BR' = Math.random() > 2 ? 'es' : 'pt-BR'; console.log('a'.localeCompare('b', l));", "`new Intl.Collator(idioma)`"],
  ["console.log('a'.localeCompare('b', 'es', { ignorePunctuation: true }));", "a opção `ignorePunctuation` de `localeCompare` ainda não é suportada"],
  ["console.log(new Intl.DisplayNames('pt-BR', { type: 'script' }).of('Latn'));", "a opção `type` de `Intl.DisplayNames` precisa ser \"region\", \"currency\", \"language\""],
  ["console.log(new Intl.DisplayNames('pt-BR', { type: 'region', style: 'short' }).of('US'));", "a opção `style` de `Intl.DisplayNames` não é suportada"],
  ["const f = new Intl.DisplayNames('pt-BR', { type: 'region' }).of; console.log(f('US'));", "DisplayNames.of"],
  ["console.log(new Intl.DisplayNames('de', { type: 'region' }).of('US'));", "o idioma \"de\" de `Intl.DisplayNames` não é suportado no ts-native; há \"pt-BR\""],
  ["import { Date } from 'native:date'; const l: string = 'pt'; console.log(new Date(0).toLocaleTimeString(l));", "o idioma de `toLocaleTimeString` precisa estar escrito na chamada"],
];
for (const [body, message] of refused) test(`refused: ${body}`, () => expect(said(body).join("\n")).toContain(message));

const accepted = [
  "const order = new Intl.Collator(); const same: (a: string, b: string) => number = order.compare; console.log(['b', 'a'].sort(same).join(), new Intl.Collator('es', { numeric: true }).compare('ñ', 'n'));",
  "function name(names: Intl.DisplayNames, code: string): string { return names.of(code) ?? code; } console.log(name(new Intl.DisplayNames('pt-BR', { type: 'region', fallback: 'none' }), 'BR'));",
  "const all: Intl.NumberFormat[] = [new Intl.NumberFormat('pt'), new Intl.NumberFormat()]; console.log(all.map((one) => one.format(1)).join());",
  "const options: Intl.NumberFormatOptions = {}; console.log(typeof options, new Intl.NumberFormat('en', {}).format(1));",
  "import { Date } from 'native:date'; function show(day: Date | undefined): string { return day?.toLocaleDateString('pt-BR') ?? '-'; } console.log(show(undefined), new Intl.DateTimeFormat('pt-BR').format());",
];
for (const body of accepted) test(`accepted: ${body}`, () => expect(said(body)).toEqual([]));
