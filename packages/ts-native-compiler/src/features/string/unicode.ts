/**
 * `toLowerCase` and `toUpperCase`, `normalize` and `localeCompare`: which runtime a call needs, decided by what is written in it, so that a program carries only
 * the tables it uses; and what does not compile, because the answer would not be the one of JavaScript.
 */
import ts from "typescript";
import { typeIsString } from "../../parser/string-iterable.ts";
import type { StringUnicodeRuntime } from "../../runtime/capability-types.ts";
import { NATIVE_TS_STRING_INTRINSICS } from "../ts/catalog.ts";

export interface UnicodeStringCall {
  runtime: StringUnicodeRuntime;
  /** The function of that runtime. */
  callee: string;
  /** How many arguments of the source it takes. */
  takes: number;
  /** The last argument of `localeCompare`'s function. */
  mode?: number;
}

/** The methods of `runtime/case.ts`. */
export const CASE_METHODS: ReadonlySet<string> = new Set(["toLowerCase", "toUpperCase", "toLocaleLowerCase", "toLocaleUpperCase"]);
const LOCALE_CASE = new Map([["toLocaleLowerCase", NATIVE_TS_STRING_INTRINSICS.toLowerCaseApi], ["toLocaleUpperCase", NATIVE_TS_STRING_INTRINSICS.toUpperCaseApi]]);
/** Languages whose order is the one of Unicode's root collation, by the ICU (`ucol_getRules` gives no rule of their own), and whose two cases are the common ones. */
const ROOT_ORDER: ReadonlySet<string> = new Set(["pt-BR", "pt-PT", "pt", "en-US", "en-GB", "en"]);
/** As `runtime/collate.ts` reads them; `numeric` adds 4. */
const SENSITIVITY = new Map([["base", 0], ["accent", 1], ["case", 2], ["variant", 3]]);
const NUMERIC = 4;

/** The call of a string method, when `member` is one, by the name of the method. */
function isStringMethodCall(call: ts.CallExpression, name: string, checker: ts.TypeChecker): boolean {
  return ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === name &&
    typeIsString(checker.getNonNullableType(checker.getTypeAtLocation(call.expression.expression)));
}

/** What `runtime/collate.ts` takes for the options of a call `of`, or what is wrong with them. */
export function collationMode(options: ts.Expression | undefined, of = "`localeCompare`"): number | string {
  if (options === undefined || isUndefined(options)) return 3;
  if (!ts.isObjectLiteralExpression(options)) return `as opções de ${of} precisam estar escritas na chamada: \`{ sensitivity: "base", numeric: true }\``;
  let sensitivity = 3, numeric = 0;
  for (const property of options.properties) {
    const name = property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) ? property.name.text : "…";
    if (name !== "sensitivity" && name !== "numeric") return `a opção \`${name}\` de ${of} ainda não é suportada; há \`sensitivity\` e \`numeric\``;
    const value = ts.isPropertyAssignment(property) ? property.initializer : undefined;
    if (name === "numeric") {
      if (value?.kind !== ts.SyntaxKind.TrueKeyword && value?.kind !== ts.SyntaxKind.FalseKeyword) return `a opção \`numeric\` de ${of} precisa ser \`true\` ou \`false\` na própria chamada`;
      numeric = value.kind === ts.SyntaxKind.TrueKeyword ? NUMERIC : 0;
      continue;
    }
    const level = value !== undefined && ts.isStringLiteralLike(value) ? SENSITIVITY.get(value.text) : undefined;
    if (level === undefined) return `a opção \`sensitivity\` de ${of} precisa ser \`"base"\`, \`"accent"\`, \`"case"\` ou \`"variant"\` na própria chamada`;
    sensitivity = level;
  }
  return sensitivity + numeric;
}

function isUndefined(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === "undefined";
}

/** Whether the language is one of `ROOT_ORDER`, or none. A name or a literal: its type says every value it can have, and reading it does nothing else. */
function isRootLanguage(locale: ts.Expression | undefined, checker: ts.TypeChecker): boolean {
  if (locale === undefined || isUndefined(locale)) return true;
  if (!ts.isStringLiteralLike(locale) && !ts.isIdentifier(locale) && !ts.isPropertyAccessExpression(locale)) return false;
  const type = checker.getTypeAtLocation(locale), parts = type.isUnion() ? type.types : [type];
  return parts.every((part) => (part.flags & ts.TypeFlags.Undefined) !== 0 || (part.isStringLiteral() && ROOT_ORDER.has(part.value)));
}

/** A call of `localeCompare` in Spanish, whose order is of `features/intl`. */
export function isSpanishCompare(call: ts.CallExpression, checker: ts.TypeChecker): boolean {
  const locale = call.arguments[1];
  if (locale === undefined || !isStringMethodCall(call, "localeCompare", checker)) return false;
  const type = checker.getTypeAtLocation(locale);
  return type.isStringLiteral() && type.value === "es" && (ts.isStringLiteralLike(locale) || ts.isIdentifier(locale) || ts.isPropertyAccessExpression(locale));
}

/** What is wrong with a call of one of these methods, or null. */
export function unicodeStringProblem(call: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const name = [...LOCALE_CASE.keys(), "localeCompare", "normalize"].find((one) => isStringMethodCall(call, one, checker));
  if (name === undefined) return null;
  if (call.arguments.some(ts.isSpreadElement)) return `\`${name}\` com \`...\` não é suportado; escreva cada argumento`;
  if (name === "normalize") return null;
  const [first, second, options] = call.arguments;
  if (!isRootLanguage(name === "localeCompare" ? second : first, checker) && !isSpanishCompare(call, checker)) {
    const has = name === "localeCompare" ? "a ordem comum do Unicode, que é a" : "as letras comuns do Unicode, que são as";
    const more = name === "localeCompare" ? ", e a de \"es\"; entre \"es\" e outro, use `new Intl.Collator(idioma)`" : "";
    return `\`${name}\` só tem ${has} de ${[...ROOT_ORDER].map((one) => `"${one}"`).join(", ")}${more}; outro idioma, ou um que só se sabe em execução, ainda não é suportado`;
  }
  if (name !== "localeCompare") return null;
  const mode = collationMode(options);
  return typeof mode === "string" ? mode : null;
}

/** The runtime of a string method called as in `call`, or null when it is not one of these. */
export function unicodeStringCall(call: ts.CallExpression): UnicodeStringCall | null {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const [first, , options] = call.arguments;
  const localeCase = LOCALE_CASE.get(call.expression.name.text);
  if (localeCase !== undefined) return { runtime: "case", callee: localeCase, takes: 0 };
  if (call.expression.name.text === "localeCompare") {
    const mode = collationMode(options);
    return typeof mode === "string" ? null : { runtime: "collate", callee: "__ntsc_string_locale_compare", takes: 1, mode };
  }
  if (call.expression.name.text !== "normalize") return null;
  if (first === undefined || isUndefined(first) || (ts.isStringLiteralLike(first) && first.text === "NFC")) {
    return { runtime: "normalize", callee: "__ntsc_string_normalize_nfc", takes: 0 };
  }
  if (ts.isStringLiteralLike(first) && first.text === "NFD") return { runtime: "normalize", callee: "__ntsc_string_normalize_nfd", takes: 0 };
  return { runtime: "normalize-compat", callee: "__ntsc_string_normalize", takes: 1 };
}

/** The runtimes that the sources of the program ask for; those of `toLowerCase` and `codePointAt` come from `stringMemberRuntimes`. */
export function unicodeStringRuntimes(program: ts.Program): StringUnicodeRuntime[] {
  const checker = program.getTypeChecker(), found = new Set<StringUnicodeRuntime>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && (isStringMethodCall(node, "normalize", checker) || isStringMethodCall(node, "localeCompare", checker))) {
      const call = unicodeStringCall(node);
      if (call !== null) found.add(call.runtime);
    }
    ts.forEachChild(node, visit);
  };
  for (const source of program.getSourceFiles()) if (!source.isDeclarationFile && /\b(?:normalize|localeCompare)\b/.test(source.text)) visit(source);
  return [...found].sort();
}
