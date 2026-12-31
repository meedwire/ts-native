/** `Intl.NumberFormat` and `n.toLocaleString(…)`: the options, read when compiling, and what `runtime/number.ts` needs of them and of each language. */
import ts from "typescript";
import { CURRENCIES } from "./data.ts";
import { formOf, localesOf, tableOf, type CallLocales } from "./locales.ts";
import { choiceOf, IntlProblem, optionsOf, textsOf, type IntlArgument } from "./plan.ts";

const OPTIONS = ["style", "currency", "minimumIntegerDigits", "minimumFractionDigits", "maximumFractionDigits", "useGrouping", "signDisplay", "notation", "compactDisplay"];

const centsOf = (currency: string): number | undefined => CURRENCIES.find(([, codes]) => codes.split(" ").includes(currency))?.[0];

/** The kinds of the parts, as `runtime/number-raw.ts` counts them: the byte before a piece of text. */
const [MONEY, LITERAL, MINUS, PLUS, GROUP, DECIMAL, PERCENT, COMPACT] = ["\u0001", "\u0002", "\u0003", "\u0004", "\u0005", "\u0006", "\u0007", "\u0008"];

/** The text around a number, each piece with its kind. A sign of letters keeps away from the digit after it: `CHF 10`, `CHF∞`. */
function aroundOf(pattern: string, sign: string, isBeforeDigit: boolean): string {
  return pattern.replace(/[^¤%]+|[¤%]/gu, (piece) => {
    if (piece === "%") return PERCENT + piece;
    if (piece !== "¤") return LITERAL + piece;
    return MONEY + sign + (isBeforeDigit && /\p{L}$/u.test(sign) ? `${LITERAL}\u00a0` : "");
  });
}

/** `|33 mil`: the space before the name is a part of its own. */
const nameOf = (entry: string): string => `|${entry.slice(0, 2)}${entry.slice(2).replace(/^(\u00a0?)/u, (space) => (space === "" ? COMPACT : LITERAL + space + COMPACT))}`;

/** Up to 21, in one letter. */
const letterOf = (count: number): string => String.fromCharCode(48 + count);

interface NumberChoices {
  readonly style: "decimal" | "currency" | "percent";
  readonly notation: "standard" | "compact";
  /** The place of `signDisplay` among its values. */
  readonly sign: number;
  readonly grouping: "auto" | "true" | "false" | "always" | "min2";
  readonly least: number;
}

/** What `runtime/number-raw.ts` reads of a language and a currency. */
function lineOf(locale: string, code: string, { style, notation, sign, grouping, least }: NumberChoices): readonly string[] {
  const { number } = tableOf(locale), firstGroup = { auto: number.leastGroup, true: 1, always: 1, min2: 2, false: 0 }[grouping], cents = centsOf(code) ?? 0;
  const money = number.signs[code] ?? code, [before = "", after = ""] = (style === "decimal" ? "#" : number[style]).split("#"), beforeDigit = before.endsWith("¤");
  return [
    `${sign}${firstGroup}${letterOf(least)}${cents}${style === "currency" ? cents : style === "percent" ? 0 : 3}${style === "percent" ? 1 : 0}`,
    DECIMAL + number.decimal, GROUP + number.group, MINUS + number.minus, PLUS + number.plus,
    aroundOf(before, money, beforeDigit), aroundOf(before, money, false), aroundOf(after, money, false), notation === "compact" ? number.compact.map(nameOf).join("") : "",
  ];
}

/** The form of a call without options: what a number inside another text is written with. */
export function numberFormOf(locales: CallLocales): string {
  return formOf(locales, [""], (one) => lineOf(one, "", { style: "decimal", notation: "standard", sign: 0, grouping: "auto", least: 1 }))[0];
}

/** The arguments of the runtime after the number: the form, the language, the currency and the two limits of digits. */
export function readNumberFormat(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  const locales = localesOf(locale, checker, of), options = optionsOf(written, OPTIONS, of);
  const style = choiceOf(options, "style", ["decimal", "currency", "percent"], of), notation = choiceOf(options, "notation", ["standard", "compact"], of);
  const signs = ["auto", "always", "never", "exceptZero", "negative"] as const, sign = signs.indexOf(choiceOf(options, "signDisplay", signs, of));
  const grouping = choiceOf(options, "useGrouping", [notation === "compact" ? "min2" : "auto", "true", "false", "always", "min2", "auto"], of);
  choiceOf(options, "compactDisplay", ["short"], of);
  const wholes = options.get("minimumIntegerDigits"), least = wholes === undefined ? 1 : ts.isNumericLiteral(wholes) ? Number(wholes.text) : 0;
  if (!Number.isInteger(least) || least < 1 || least > 21) throw new IntlProblem(`a opção \`minimumIntegerDigits\` de ${of} precisa ser um número de 1 a 21, na própria chamada`);
  if (style === "percent" && notation === "compact") throw new IntlProblem(`${of} com \`style: "percent"\` e \`notation: "compact"\` juntos não é suportado no ts-native; use um dos dois`);
  const currency = style === "currency" ? options.get("currency") : undefined, currencies = currency === undefined ? [] : textsOf(currency, checker);
  if (style === "currency" && currency === undefined) throw new IntlProblem(`${of} com \`style: "currency"\` precisa de \`currency\`, por exemplo "BRL"`);
  if (currencies === null) throw new IntlProblem(`a moeda de ${of} precisa estar escrita na chamada, ou ter um tipo que diga quais são (\`"BRL" | "USD"\`): só elas vão para o programa`);
  const other = currencies.find((code) => centsOf(code) === undefined);
  if (other !== undefined) throw new IntlProblem(`a moeda "${other}" de ${of} não é suportada no ts-native: escreva o código de três letras maiúsculas da ISO 4217 de uma moeda em uso; as que mudam de casas de uma versão do ICU para outra (COP, HUF, IDR) ficam de fora`);
  const [form, name] = formOf(locales, currencies.length === 0 ? [""] : currencies, (one, code) => lineOf(one, code, { style, notation, sign, grouping, least }));
  return [form, name, currency ?? "", options.get("minimumFractionDigits"), options.get("maximumFractionDigits")];
}
