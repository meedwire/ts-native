/** `Intl.Collator` and `Intl.DisplayNames`: the options, read when compiling, and what their runtimes need of each language. */
import ts from "typescript";
import { collationMode } from "../string/unicode.ts";
import { formOf, localesOf } from "./locales.ts";
import { NAMES } from "./names-data.ts";
import { SAME_AS } from "./data.ts";
import { choiceOf, IntlProblem, named, optionsOf, type IntlArgument, type IntlPlan } from "./plan.ts";
import type { NamesTable } from "./tables.ts";

export function readCollator(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] | IntlPlan {
  const locales = localesOf(locale, checker, of), mode = collationMode(written, of);
  if (typeof mode === "string") throw new IntlProblem(mode);
  // The others have the order that is common to all of Unicode, so which one of them it is does not matter.
  if (!locales.names.includes("es")) return [mode, locales.written ?? ""];
  return { runtime: "__ntsc_intl_collator_spanish", args: [mode, formOf(locales, [""], () => [])[1]] };
}

const namesOf = (locale: string): NamesTable => NAMES[SAME_AS[locale] ?? locale] ?? { region: "", currency: "", language: "", script: "", own: "", mixed: "" };

/** Each `code=name` of a table, as a piece. */
const packed = (table: string): string => (table === "" ? "" : table.split("|").map(named).join(""));

export function readDisplayNames(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string): readonly IntlArgument[] | IntlPlan {
  const locales = localesOf(locale, checker, of), options = optionsOf(written, ["type", "fallback"], of);
  const isAbsent = choiceOf(options, "fallback", ["code", "none"], of) === "none" ? 1 : 0;
  if (!options.has("type")) throw new IntlProblem(`${of} precisa de \`type\` na própria chamada: "region", "currency" ou "language"`);
  const type = choiceOf(options, "type", ["region", "currency", "language"], of);
  if (type !== "language") return [...formOf(locales, [""], (one) => [packed(namesOf(one)[type])]), type === "region" ? 2 : 3, isAbsent];
  return {
    runtime: "__ntsc_intl_names_language",
    args: [...formOf(locales, [""], (one) => {
      const { own, script, region, language, mixed } = namesOf(one), left = new Set(mixed.split(" "));
      // Inside the ones of the language, the brackets of a name are square.
      const inside = region.split("|").filter((entry) => !left.has(entry.slice(0, entry.indexOf("=")))).join("|").replaceAll("(", "[").replaceAll(")", "]");
      return [own, script, inside, language].map(packed);
    }), isAbsent],
  };
}
