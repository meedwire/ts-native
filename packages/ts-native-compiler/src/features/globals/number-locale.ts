/**
 * `n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })`: the language and the options are written in the call, so that what the runtime
 * does not know is refused when compiling. Without a language JavaScript takes the one of the machine, and the same program gives another text elsewhere.
 */
import ts from "typescript";

const LOCALES = ["pt-BR", "pt-PT", "pt", "en-US", "en-GB", "en"];
/** As `runtime/number-locale.ts` writes them. COP is out: the ICU of Node gives it no cents and the one of Bun gives two. */
const CURRENCIES = ["BRL", "USD", "EUR", "GBP", "JPY", "ARS", "CLP", "MXN", "CAD", "AUD", "CNY", "CHF", "PYG", "UYU", "PEN", "BOB", "INR", "KRW", "NZD"];
const STYLES = ["decimal", "currency", "percent"];
const OPTIONS = ["style", "currency", "minimumFractionDigits", "maximumFractionDigits", "useGrouping"];

export interface NumberLocale {
  locale: ts.Expression;
  style: string;
  currency: ts.Expression | null;
  least: ts.Expression | null;
  most: ts.Expression | null;
  /** 0 none, 1 always, 2 as the language does. */
  grouping: number;
}

/** `toLocaleString` called on a number: a Date and a list have methods of that name too. */
export function isNumberLocaleCall(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "toLocaleString") return false;
  return (checker.getNonNullableType(checker.getTypeAtLocation(node.expression.expression)).flags & ts.TypeFlags.NumberLike) !== 0;
}

const list = (values: readonly string[]): string => values.map((one) => `"${one}"`).join(", ");

/** Every value that the expression can have is one of `values`. */
function isOneOf(node: ts.Expression, values: readonly string[], checker: ts.TypeChecker): boolean {
  const type = checker.getTypeAtLocation(node);
  return (type.isUnion() ? type.types : [type]).every((part) => part.isStringLiteral() && values.includes(part.value));
}

/** The call as the runtime takes it, or why it does not. */
export function readNumberLocale(node: ts.CallExpression, checker: ts.TypeChecker): NumberLocale | string {
  const [locale, options] = node.arguments;
  if (locale === undefined || ts.isIdentifier(locale) && locale.text === "undefined") {
    return "`toLocaleString` de um número precisa do idioma: `n.toLocaleString(\"pt-BR\")`; sem ele o texto mudaria de uma máquina para outra";
  }
  if (node.arguments.some(ts.isSpreadElement)) return "`toLocaleString` com `...` não é suportado; escreva cada argumento";
  if (!isOneOf(locale, LOCALES, checker)) return `\`toLocaleString\` de um número só tem os idiomas ${list(LOCALES)}, escritos na chamada ou com esse tipo; outro, ou um que só se sabe em execução, não é suportado no ts-native`;
  const read: NumberLocale = { locale, style: "decimal", currency: null, least: null, most: null, grouping: 2 };
  if (options === undefined) return read;
  if (!ts.isObjectLiteralExpression(options)) return "as opções de `toLocaleString` precisam estar escritas na chamada: `{ style: \"currency\", currency: \"BRL\" }`";
  for (const property of options.properties) {
    const name = property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) ? property.name.text : "…";
    const value = ts.isPropertyAssignment(property) ? property.initializer : ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
    if (value === undefined || !OPTIONS.includes(name)) return `a opção \`${name}\` de \`toLocaleString\` não é suportada no ts-native; há ${OPTIONS.map((one) => `\`${one}\``).join(", ")}`;
    if (name === "style") {
      if (!ts.isStringLiteralLike(value) || !STYLES.includes(value.text)) return `a opção \`style\` de \`toLocaleString\` precisa ser ${list(STYLES)} na própria chamada`;
      read.style = value.text;
    } else if (name === "useGrouping") {
      if (value.kind !== ts.SyntaxKind.TrueKeyword && value.kind !== ts.SyntaxKind.FalseKeyword) return "a opção `useGrouping` de `toLocaleString` precisa ser `true` ou `false` na própria chamada";
      read.grouping = value.kind === ts.SyntaxKind.TrueKeyword ? 1 : 0;
    } else if (name === "currency") {
      if (!isOneOf(value, CURRENCIES, checker)) return `\`toLocaleString\` só tem as moedas ${CURRENCIES.join(", ")}, escritas na chamada ou com esse tipo; outra não é suportada no ts-native`;
      read.currency = value;
    } else if (name === "minimumFractionDigits") read.least = value;
    else read.most = value;
  }
  if (read.style === "currency" && read.currency === null) return "`toLocaleString` com `style: \"currency\"` precisa de `currency`, por exemplo \"BRL\"";
  return read;
}
