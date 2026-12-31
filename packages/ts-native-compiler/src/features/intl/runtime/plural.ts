/**
 * `Intl.PluralRules`, and the category of a number for `Intl.RelativeTimeFormat`. The form (`features/intl/words.ts`) has, for each language of the call,
 * the category of 204 numbers, a digit each: `PluralTable` of `features/intl/tables.ts` says which.
 */
import { mem } from "native:mem";
import { __ntsc_intl_line } from "./form-line.ts";

type __NtscIntlPluralRule = "zero" | "one" | "two" | "few" | "many" | "other";

/** Where the table has the category of a finite number that is not negative, rounded as it is written: half up, to three digits after the point. */
export function __ntsc_intl_plural_place(x: number): number {
  let whole = Math.floor(x);
  if (whole !== x) {
    // Each of the two is the number nearest to that decimal, so what is written as `1.0005` is not under it.
    if (x >= (whole * 10000 + 9995) / 10000) whole += 1;
    else if (x >= (whole * 10000 + 5) / 10000) return whole < 2 ? 201 + whole : 203;
  }
  if (whole < 100) return whole;
  return whole % 1000000 === 0 ? 200 : 100 + whole % 100;
}

export class __NtscIntlPlural {
  /** Keeps the table where it is. */
  form: string;
  line: number;

  constructor(form: string, locale: string) {
    this.form = form;
    this.line = __ntsc_intl_line(form, locale);
  }
}

export function __ntsc_intl_plural_new(form: string, locale: string): __NtscIntlPlural {
  return new __NtscIntlPlural(form, locale);
}

export function __ntsc_intl_plural_select(rules: __NtscIntlPlural, x: number): __NtscIntlPluralRule {
  const magnitude = x < 0 ? -x : x;
  if (!(magnitude < Infinity)) return "other";
  switch (mem.readU8(rules.line, __ntsc_intl_plural_place(magnitude)) - 48) {
    case 0: return "zero";
    case 1: return "one";
    case 2: return "two";
    case 3: return "few";
    case 4: return "many";
    default: return "other";
  }
}
