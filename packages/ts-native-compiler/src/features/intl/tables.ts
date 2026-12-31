/**
 * What is known of each language, by service. Only the compiler has it (`data.ts`, made by scripts/generate/gen-intl-tables.ts): what a call needs of its
 * languages goes to the program as a text of that call, so a language that nobody names is not in the binary, nor is a service that nobody uses.
 */
export interface NumberTable {
  decimal: string;
  group: string;
  /** How many digits the first group needs: 2 is `1234` and `12 345`. */
  leastGroup: number;
  minus: string;
  plus: string;
  /** Where the number (`#`) and the sign of the currency (`¤`) go, after the minus or the plus. */
  percent: string;
  currency: string;
  /** Of `notation: "compact"`: from the power of ten of the first letter (base 36), the number is divided by the one of the second, and the rest is written after it. */
  compact: readonly string[];
  /** The signs that are not the code of the currency. */
  signs: Readonly<Record<string, string>>;
}

/**
 * How a day and a time are written. In a pattern, `%` and a letter is a field and the rest is text: `y` `Y` the year, `m` `M` the month, `d` `D` the day,
 * `h` `H` the hour from 1 to 12, `t` `T` from 0 to 23, `k` `K` from 1 to 24, `i` `I` the minute, `s` `S` the second (the capital has two digits), `a` the
 * half of the day, `w0` the weekday and `b0` the month in the list of names of that number.
 * The options are counted as digits: absent is 0, and then the values in the order of `DATE_FIELDS` in `date.ts`.
 */
export interface DateTable {
  /** The clock of a call without `hour12`. */
  hour12: boolean;
  weekdays: readonly string[];
  months: readonly string[];
  halves: string;
  /** By `weekday`, `year`, `month` and `day`, one in each line. */
  days: string;
  /** By `hour`, `minute` and `second`, with 12 hours and then with 24. */
  times: readonly string[];
  /** What goes between a day and a time, and which one each of `days` has. */
  joins: readonly string[];
  dayJoins: string;
  /** The pairs that are not the two patterns with that between them, by the numbers of the day, of the clock and of the time. */
  own: Readonly<Record<string, string>>;
  /** Of `dateStyle` full, long, medium and short; of `timeStyle` medium and short, by clock. */
  dayStyles: readonly string[];
  timeStyles: readonly (readonly string[])[];
  styleJoins: string;
}

/**
 * The category of a number, as a digit: zero, one, two, few, many and other, from 0 to 5. 204 of them: of the numbers under 100; of a larger one by its last
 * two digits; of whole millions; and of a number with something after the point, by its whole part: 0, 1 and any other.
 */
export interface PluralTable {
  cardinal: string;
  ordinal: string;
}

export const STYLES = ["long", "short", "narrow"] as const;
export const UNITS = ["second", "minute", "hour", "day", "week", "month", "quarter", "year"] as const;

/** By style. */
export type RelativeTable = readonly {
  /** By unit, then what is to come and what is gone, then by category of the number, in the order of the digits that the language has. `#` is the number. */
  patterns: readonly (readonly string[])[];
  /** By unit, what `numeric: "auto"` says from -2 to 2, or nothing. */
  words: readonly (readonly string[])[];
}[];

/** What `Intl.ListFormat` joins. */
export const LIST_TYPES = ["conjunction", "disjunction", "unit"] as const;
/**
 * By type and style, what goes between the items: of two, after the first one, after one of the middle and before the last one. Then, when the last item can
 * change it as in Spanish, which change it is (1 `y` to `e`, 2 `o` to `u`), and what goes between two and before the last one after it.
 */
export type ListTable = readonly (readonly (readonly string[])[])[];

export interface LocaleTable {
  number: NumberTable;
  date: DateTable;
  plural: PluralTable;
  relative: RelativeTable;
  list: ListTable;
}

/** What `Intl.DisplayNames` says of each code: `code=name`, with `|` between one and the next. */
export interface NamesTable {
  region: string;
  currency: string;
  /** Of `type: "language"`: the languages, where `code>other` is another name of a language, and the scripts inside the brackets of one. */
  language: string;
  script: string;
  /** The languages with a region or a script that have a name of their own (`en-US`). */
  own: string;
  /** The regions that are no more and that each language gives to another one (`SU`), by code: `type: "language"` does not name them. */
  mixed: string;
}
