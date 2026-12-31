/** `Intl.PluralRules`, `Intl.RelativeTimeFormat` and `Intl.ListFormat`: the options, read when compiling, and what their runtimes need of each language. */
import ts from "typescript";
import { formOf, localesOf, tableOf } from "./locales.ts";
import { numberFormOf } from "./number.ts";
import { choiceOf, named, optionsOf, type IntlArgument } from "./plan.ts";
import { LIST_TYPES, STYLES } from "./tables.ts";

export function readPluralRules(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  const why = "a categoria é a do número com até três casas; arredonde o número antes";
  const options = optionsOf(written, ["type"], of, { minimumFractionDigits: why, maximumFractionDigits: why, minimumIntegerDigits: why }), type = choiceOf(options, "type", ["cardinal", "ordinal"], of);
  return formOf(localesOf(locale, checker, of), [""], (one) => [tableOf(one).plural[type]]);
}

export function readRelativeFormat(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  const locales = localesOf(locale, checker, of), options = optionsOf(written, ["numeric", "style"], of);
  const style = STYLES.indexOf(choiceOf(options, "style", STYLES, of)), hasWords = choiceOf(options, "numeric", ["always", "auto"], of) === "auto";
  const [form, name] = formOf(locales, [""], (one) => {
    const { plural: { cardinal }, relative } = tableOf(one), categories = [...new Set(cardinal)].sort(), table = relative[style];
    const units = (table?.patterns ?? []).map((patterns, unit) => [...patterns, ...(hasWords ? table?.words[unit] ?? [] : [])].map(named).join(""));
    return [`${categories.length}${hasWords ? 1 : 0}${cardinal.replace(/./g, (category) => String(categories.indexOf(category)))}${units.join("")}`];
  });
  return [form, name, numberFormOf(locales)];
}

export function readListFormat(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  const locales = localesOf(locale, checker, of), options = optionsOf(written, ["type", "style"], of);
  const type = LIST_TYPES.indexOf(choiceOf(options, "type", LIST_TYPES, of)), style = STYLES.indexOf(choiceOf(options, "style", STYLES, of));
  return formOf(locales, [""], (one) => {
    const [pair = "", start = "", middle = "", end = "", change = "0", ...changed] = tableOf(one).list[type]?.[style] ?? [];
    return [change + [pair, start, middle, end, ...changed].map(named).join("")];
  });
}
