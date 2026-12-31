/**
 * The languages of a call: written in it, or with a type that says which they can be. A call without one takes the language of the system among those that
 * the program names somewhere (`runtime/locale.ts`).
 */
import ts from "typescript";
import { LOCALES, SAME_AS } from "./data.ts";
import { IntlProblem, isUndefined, listed, textsOf, type IntlArgument } from "./plan.ts";
import type { LocaleTable } from "./tables.ts";

const NAMES: readonly string[] = [...Object.keys(LOCALES), ...Object.keys(SAME_AS)];

export function tableOf(locale: string): LocaleTable {
  const table = LOCALES[SAME_AS[locale] ?? locale];
  if (table === undefined) throw new Error(`intl: no table of ${locale}`);
  return table;
}

/** `Intl` of the standard library, not a name of the program. */
export function isIntl(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return ts.isIdentifier(node) && node.text === "Intl" && checker.getSymbolAtLocation(node)?.declarations?.some((one) => one.getSourceFile().hasNoDefaultLib) === true;
}

/** The argument with the language, in each call that takes one. */
function localeArgument(node: ts.Node, checker: ts.TypeChecker): ts.Expression | undefined {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const { expression: from, name: { text: name } } = node.expression;
  if (name === "localeCompare") return node.arguments?.[1];
  return name.startsWith("toLocale") || isIntl(from, checker) ? node.arguments?.[0] : undefined;
}

const cited = new WeakMap<ts.TypeChecker, readonly string[]>();

/** The languages that the program names, in the order they are written: what a call without one chooses from. */
export function citedLocales(program: ts.Program): readonly string[] {
  const checker = program.getTypeChecker(), known = cited.get(checker);
  if (known !== undefined) return known;
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    const locale = localeArgument(node, checker);
    if (locale !== undefined) for (const text of textsOf(locale, checker) ?? []) if (NAMES.includes(text)) found.add(text);
    ts.forEachChild(node, visit);
  };
  for (const source of program.getSourceFiles()) if (!source.isDeclarationFile && /\bIntl\b|\btoLocale|\blocaleCompare\b/.test(source.text)) visit(source);
  const all = [...found];
  cited.set(checker, all);
  return all;
}

export interface CallLocales {
  /** Every one that the call can have. */
  readonly names: readonly string[];
  /** What the runtime takes: the expression of the program, or null for the one of the system. */
  readonly written: ts.Expression | null;
}

/** The languages of a call `of`, whose argument is `node`. */
export function localesOf(node: ts.Expression | undefined, checker: ts.TypeChecker, of: string): CallLocales {
  if (node === undefined || isUndefined(node)) {
    const names = cited.get(checker) ?? [];
    if (names.length === 0) throw new IntlProblem(`${of} sem idioma usa o do sistema entre os que o programa cita, e este não cita nenhum; escreva o idioma: ${listed(NAMES)}`);
    return { names, written: null };
  }
  const names = textsOf(node, checker);
  if (names === null) throw new IntlProblem(`o idioma de ${of} precisa estar escrito na chamada, ou ter um tipo que diga quais são (\`"pt-BR" | "en-US"\`): só eles vão para o programa. Há ${listed(NAMES)}`);
  const other = names.find((name) => !NAMES.includes(name));
  if (other !== undefined) throw new IntlProblem(`o idioma "${other}" de ${of} não é suportado no ts-native; há ${listed(NAMES)}`);
  return { names, written: node };
}

/** The text with a line for each language and each of `others` (a currency), and the argument that says which language it is. */
export function formOf(locales: CallLocales, others: readonly string[], line: (locale: string, other: string) => readonly string[]): readonly [form: string, locale: IntlArgument] {
  const form = `\n${locales.names.flatMap((name) => others.map((other) => `${[`${name} ${other}`, ...line(name, other)].join("\t")}\n`)).join("")}`;
  return [form, locales.written ?? { runtime: "__ntsc_intl_locale", args: [form] }];
}
