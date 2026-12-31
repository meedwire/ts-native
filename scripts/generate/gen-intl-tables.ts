/**
 * The languages of `Intl`: what the compiler knows of each one (`features/intl/tables.ts`), measured through the `Intl` of the Node of this machine.
 * Nothing is downloaded.
 *
 *   node --experimental-strip-types scripts/generate/gen-intl-tables.ts
 *
 * A new language is one more name in LOCALES. What the runtime cannot write as that language does (a sign after the number, other digits) stops the
 * generator with what it is. The Bun of this machine is asked too: a currency in which the two differ is left out, because they change from one version
 * of the ICU to another; any other difference is said.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LIST_TYPES, STYLES, UNITS, type DateTable, type ListTable, type LocaleTable, type NamesTable, type NumberTable, type PluralTable, type RelativeTable } from "../../packages/ts-native-compiler/src/features/intl/tables.ts";

const LOCALES = ["pt-BR", "pt-PT", "es", "en-US", "en-GB"];
/** Short names, which are the same as a language of the list in everything. */
const SAME_AS = { pt: "pt-BR", en: "en-US" };

interface Measured { currencies: Record<string, number>; locales: Record<string, LocaleTable> }
interface Part { type: string; value: string }

function stop(why: string): never {
  throw new Error(`gen-intl-tables: ${why}`);
}
const textOf = (parts: readonly Part[], type: string): string => parts.find((part) => part.type === type)?.value ?? stop(`no ${type} in ${JSON.stringify(parts)}`);

/** The parts of a number with `#` in place of the digits and `¤` in place of the currency; the sign has to be the first thing. */
function patternOf(parts: readonly Part[], locale: string): string {
  if (parts[0]?.type !== "minusSign") stop(`${locale}: the minus is not before the number, which runtime/number.ts does not write: ${JSON.stringify(parts)}`);
  let out = "";
  for (const { type, value } of parts.slice(1)) {
    const letter = type === "currency" ? "¤" : type === "literal" || type === "percentSign" ? value : "#";
    if (letter !== "#" || !out.endsWith("#")) out += letter;
  }
  return out;
}

function numberTable(locale: string, currencies: Readonly<Record<string, number>>): NumberTable {
  const plain = new Intl.NumberFormat(locale), parts = plain.formatToParts(-1234567.5), compact: string[] = [];
  if (plain.resolvedOptions().numberingSystem !== "latn") stop(`${locale}: other digits`);
  const short = new Intl.NumberFormat(locale, { notation: "compact" });
  for (let power = 3; power <= 14; power++) {
    const one = short.formatToParts(10 ** power), other = short.formatToParts(2 * 10 ** power), whole = one.filter((part) => part.type === "integer").map((part) => part.value).join("");
    const after = (made: readonly Part[]): string => made.filter((part) => part.type === "compact" || part.type === "literal").map((part) => part.value).join("");
    if (after(one) !== after(other)) stop(`${locale}: the short name of 10^${power} has a plural`);
    const entry = (power - whole.length + 1).toString(36) + after(one);
    if (compact.at(-1)?.slice(1) !== entry) compact.push(power.toString(36) + entry);
  }
  const signs: Record<string, string> = {};
  for (const currency of Object.keys(currencies)) {
    const sign = textOf(new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(1), "currency");
    if (sign !== currency) signs[currency] = sign;
  }
  return {
    decimal: textOf(parts, "decimal"), group: textOf(parts, "group"), leastGroup: plain.formatToParts(1234).some((part) => part.type === "group") ? 1 : 2,
    minus: textOf(parts, "minusSign"), plus: textOf(new Intl.NumberFormat(locale, { signDisplay: "always" }).formatToParts(1), "plusSign"),
    percent: patternOf(new Intl.NumberFormat(locale, { style: "percent" }).formatToParts(-0.5), locale),
    currency: patternOf(new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).formatToParts(-0.5), locale), compact, signs,
  };
}

type Fields = Readonly<Record<string, string | boolean>>;

/** Every way to write the options of `names`, in the order of `DateTable`: each one absent, then with each of its values, the last name changing first. */
const written = (names: readonly (readonly [string, readonly string[]])[]): Fields[] =>
  names.reduce<Fields[]>((all, [name, values]) => all.flatMap((one) => [one, ...values.map((value) => ({ ...one, [name]: value }))]), [{}]);
const DAYS = written([["weekday", ["long", "short", "narrow"]], ["year", ["numeric", "2-digit"]], ["month", ["numeric", "2-digit", "long", "short", "narrow"]], ["day", ["numeric", "2-digit"]]]);
const TIMES = written([["hour", ["numeric", "2-digit"]], ["minute", ["numeric", "2-digit"]], ["second", ["numeric", "2-digit"]]]);
const DAY_STYLES = ["full", "long", "medium", "short"], TIME_STYLES = ["medium", "short"], CLOCKS = [true, false];

function dateTable(locale: string): DateTable {
  const weekdays: string[] = [], months: string[] = [];
  const formats = new Map<string, Intl.DateTimeFormat>();
  const partsAt = (options: Fields, instant: number): Part[] => {
    const key = JSON.stringify(options), format = formats.get(key) ?? new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    formats.set(key, format);
    return format.formatToParts(instant);
  };
  /** The place of the names in the list, where they enter when they are new. */
  const listed = (names: readonly string[], list: string[]): string => {
    const text = names.join("|"), at = list.indexOf(text);
    if (at < 0 && list.length === 10) stop(`${locale}: more than ten lists of names`);
    return String(at < 0 ? list.push(text) - 1 : at);
  };
  let halves = "";
  const sample = Date.UTC(2001, 1, 3, 4, 5, 6);
  const sampleOf = (options: Fields): string => partsAt(options, sample).map(({ type, value }) => (type === "literal" ? value : `{${type} ${value}}`)).join("");
  const patternOf = (options: Fields): string => {
    // A Saturday, the 3rd of February of 2001 at 4:05:06: each value says how it is written.
    const of = (type: string, instant: number): string => textOf(partsAt(options, instant), type);
    const letters: Record<string, Record<string, string>> = { year: { 2001: "y", "01": "Y" }, month: { 2: "m", "02": "M" }, day: { 3: "d", "03": "D" }, minute: { 5: "i", "05": "I" }, second: { 6: "s", "06": "S" } };
    return partsAt(options, sample).map(({ type, value }) => {
      if (type === "literal") return value.includes("%") ? stop(`${locale}: a % in a date`) : value;
      const letter = letters[type]?.[value];
      if (letter !== undefined) return `%${letter}`;
      if (type === "weekday") return `%w${listed(Array.from({ length: 7 }, (_, day) => of("weekday", Date.UTC(2001, 1, 4 + day))), weekdays)}`;
      if (type === "month") return `%b${listed(Array.from({ length: 12 }, (_, month) => of("month", Date.UTC(2001, month, 3))), months)}`;
      if (type === "hour") {
        const midnight = of("hour", Date.UTC(2001, 1, 3)), evening = of("hour", Date.UTC(2001, 1, 3, 23)), hour = { "12 11": "h", "0 23": "t", "00 23": "t", "24 23": "k" }[`${midnight} ${evening}`];
        return hour === undefined ? stop(`${locale}: the clock ${midnight} ${evening}`) : `%${value === "04" ? hour.toUpperCase() : hour}`;
      }
      if (type === "dayPeriod") {
        const two = `${value}|${of("dayPeriod", Date.UTC(2001, 1, 3, 16))}`;
        if (halves !== "" && halves !== two) stop(`${locale}: ${halves} and ${two}`);
        halves = two;
        return "%a";
      }
      return stop(`${locale}: ${type} ${value}`);
    }).join("");
  };
  // Without a clock written, the language has one of the two.
  const usual = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 === true;
  const withClock = (options: Fields, clock: boolean): Fields => ("hour" in options || "timeStyle" in options ? { ...options, hour12: clock } : options);
  const days = DAYS.map((one) => (Object.keys(one).length === 0 ? "" : patternOf(one))), dayStyles = DAY_STYLES.map((dateStyle) => patternOf({ dateStyle }));
  const times = CLOCKS.map((clock) => TIMES.map((one) => (Object.keys(one).length === 0 ? "" : patternOf(withClock(one, clock))))), timeStyles = CLOCKS.map((clock) => TIME_STYLES.map((timeStyle) => patternOf({ timeStyle, hour12: clock })));
  const own: Record<string, string> = {};
  /** What is between a day and a time, the same for every time; a pair that is not made so has a pattern of its own. */
  const joined = (options: Fields, all: readonly Fields[], key: (clock: number, time: number) => string): string => {
    const seen = new Map<string, [string, Fields][]>(), day = sampleOf(options);
    CLOCKS.forEach((clock, clockAt) => all.forEach((time, timeAt) => {
      if (Object.keys(time).length === 0) return;
      const both = { ...options, ...withClock(time, clock) }, whole = sampleOf(both), alone = sampleOf(withClock(time, clock));
      if (clock === usual && whole !== sampleOf({ ...options, ...time })) stop(`${locale}: the clock of ${JSON.stringify({ ...options, ...time })}`);
      const between = whole.startsWith(day) && whole.endsWith(alone) ? whole.slice(day.length, whole.length - alone.length) : "%";
      seen.set(between, [...(seen.get(between) ?? []), [key(clockAt, timeAt), both]]);
    }));
    const [[between] = stop(day), ...others] = [...seen].sort((one, other) => other[1].length - one[1].length);
    for (const [at, both] of others.flatMap(([, pairs]) => pairs)) own[at] = patternOf(both);
    return between;
  };
  const glues = days.map((day, at) => (day === "" ? "" : joined(DAYS[at] ?? {}, TIMES, (clock, time) => `${at} ${clock} ${time}`)));
  const styleGlues = DAY_STYLES.map((dateStyle, at) => joined({ dateStyle }, TIME_STYLES.map((timeStyle) => ({ timeStyle })), (clock, time) => `style ${at} ${clock} ${time}`));
  const kinds = [...new Set([...glues, ...styleGlues])];
  if (Object.keys(own).some((key) => key.startsWith("style"))) stop(`${locale}: a style with a pattern of its own`);
  const place = (list: readonly string[]): string => list.map((glue) => kinds.indexOf(glue)).join("");
  return {
    hour12: usual, weekdays, months, halves, days: days.join("\n"), times: times.map((all) => all.join("\n")), joins: kinds, dayJoins: place(glues), own,
    dayStyles, timeStyles, styleJoins: place(styleGlues),
  };
}

const CATEGORIES: readonly string[] = ["zero", "one", "two", "few", "many", "other"];

/** Where the table of a language has the category of a number, as `runtime/plural.ts` reads it. */
function pluralAt(n: number): number {
  const whole = Math.floor(n);
  if (whole !== n) return 201 + Math.min(whole, 2);
  return whole < 100 ? whole : whole % 1000000 === 0 ? 200 : 100 + whole % 100;
}

function pluralTable(locale: string): PluralTable {
  const tableOf = (type: "cardinal" | "ordinal"): string => {
    const rules = new Intl.PluralRules(locale, { type }), digit = (n: number): string => String(CATEGORIES.indexOf(rules.select(n)));
    const table = [...Array.from({ length: 100 }, (_, n) => n), ...Array.from({ length: 100 }, (_, n) => 100 + n), 1000000, 0.5, 1.5, 2.5].map(digit).join("");
    for (let n = 0; n < 30000; n++) for (const one of [n, n * 1000, n * 1000000 + n % 7, n / 8, n / 10]) if (table[pluralAt(one)] !== digit(one)) stop(`${locale}: the ${type} category of ${one} does not come from its last two digits`);
    return table;
  };
  return { cardinal: tableOf("cardinal"), ordinal: tableOf("ordinal") };
}

function relativeTable(locale: string, { cardinal }: PluralTable): RelativeTable {
  const categories = [...new Set(cardinal)].sort(), samples = [...Array.from({ length: 200 }, (_, n) => n), 1000000, 0.5, 1.5, 2.5];
  return STYLES.map((style) => {
    const plain = new Intl.RelativeTimeFormat(locale, { style }), auto = new Intl.RelativeTimeFormat(locale, { style, numeric: "auto" });
    const patternAt = (value: number, unit: (typeof UNITS)[number]): string => {
      const parts = plain.formatToParts(value, unit), first = parts.findIndex((part) => part.type !== "literal"), count = parts.filter((part) => part.type !== "literal").length;
      if (parts.slice(first, first + count).some((part) => part.type === "literal") || parts.some((part) => part.value.includes("#"))) stop(`${locale}: ${JSON.stringify(parts)}`);
      const said = (some: readonly Part[]): string => some.map((part) => part.value).join("");
      return `${said(parts.slice(0, first))}#${said(parts.slice(first + count))}`;
    };
    return {
      patterns: UNITS.map((unit) => [1, -1].flatMap((side) => categories.map((category) => {
        const made = [...new Set(samples.filter((_, at) => cardinal[at] === category).map((n) => patternAt(side * n, unit)))];
        // Zero is to come or gone by its sign.
        return made.length === 1 && made[0] !== undefined ? made[0] : stop(`${locale}: ${unit} ${category} ${made.join(" ")}`);
      }))),
      words: UNITS.map((unit) => [-2, -1, 0, 1, 2].map((value) => {
        const parts = auto.formatToParts(value, unit);
        if (auto.format(-0, unit) !== auto.format(0, unit) && parts.length === 1) stop(`${locale}: ${unit} has two words for zero`);
        return parts.length === 1 && parts[0]?.type === "literal" ? parts[0].value : "";
      })),
    };
  });
}

function listTable(locale: string): ListTable {
  return LIST_TYPES.map((type) => STYLES.map((style) => {
    const format = new Intl.ListFormat(locale, { type, style });
    const between = (items: readonly string[]): string[] => {
      const parts = format.formatToParts(items);
      if (parts.some((part, at) => (part.type === "element") !== (at % 2 === 0))) stop(`${locale}: a list with something before the first item or after the last one`);
      return parts.filter((part) => part.type === "literal").map((part) => part.value);
    };
    const [pair = stop(locale)] = between(["x", "x"]), [start = stop(locale), middle = stop(locale), other, end = stop(locale)] = between(["x", "x", "x", "x", "x"]);
    if (other !== middle || between(["x", "x", "x"]).join() !== [start, end].join()) stop(`${locale}: the middle of a list`);
    const changed = (last: string): string[] => [...between(["x", last]), ...between(["x", "x", last]).slice(1)];
    for (const [kind, last] of [["1", "io"], ["2", "ho"]] as const) if (changed(last).join() !== [pair, end].join()) return [pair, start, middle, end, kind, ...changed(last)];
    return [pair, start, middle, end];
  }));
}

const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"], PAIRS = LETTERS.flatMap((one) => LETTERS.map((two) => one + two)), TRIPLES = PAIRS.flatMap((pair) => LETTERS.map((one) => pair + one));
const REGION_CODES = [...PAIRS.map((pair) => pair.toUpperCase()), ...Array.from({ length: 1000 }, (_, code) => String(code).padStart(3, "0"))];
const SCRIPT_CODES = LETTERS.flatMap((one) => TRIPLES.map((rest) => one.toUpperCase() + rest));

/** The names of `Intl.DisplayNames`, only of Node: Bun has another data for them. */
function namesTable(locale: string): NamesTable {
  const table = (type: Intl.DisplayNamesType, codes: readonly string[]): Map<string, string> => {
    const names = new Intl.DisplayNames(locale, { type, fallback: "none" });
    return new Map(codes.flatMap((code): [string, string][] => {
      const name = names.of(code);
      if (name !== undefined && (/[|=>\n\t]/.test(name) || Buffer.byteLength(name) > 80)) stop(`${locale}: the name of ${code} is ${name}`);
      return name === undefined ? [] : [[code, name]];
    }));
  };
  const written = (names: ReadonlyMap<string, string>): string => [...names].map(([code, name]) => `${code}=${name}`).join("|");
  const region = table("region", REGION_CODES), script = table("script", SCRIPT_CODES), all = table("language", [...PAIRS, ...TRIPLES]), other = new Map<string, string>(), language = new Map<string, string>();
  for (const [code, name] of all) {
    const [usual = stop(code)] = Intl.getCanonicalLocales(code);
    if (usual === code) language.set(code, name);
    else other.set(code, usual);
  }
  for (const [code, usual] of other) if (!language.has(usual.split("-")[0] ?? "") || !/^[a-z]+(?:-[A-Z][a-z]{3}|-[A-Z]{2})?$/.test(usual)) stop(`${locale}: ${code} is ${usual}`);
  const own = new Map<string, string>(), mixed = new Set<string>(), names = new Intl.DisplayNames(locale, { type: "language", fallback: "none" });
  for (const [code, name] of language) {
    for (const [more, said] of [...region, ...script]) {
      const whole = names.of(`${code}-${more}`);
      if (whole === `${name} (${said.replaceAll("(", "[").replaceAll(")", "]")})`) continue;
      if (whole === undefined || whole.startsWith(`${name} (`)) mixed.add(more);
      else own.set(`${code}-${more}`, whole);
    }
  }
  if (own.size > 40 || mixed.size > 20 || [...mixed].some((code) => !region.has(code))) stop(`${locale}: ${[...own.keys()].join(" ")}; ${[...mixed].join(" ")}`);
  return {
    region: written(region), currency: written(table("currency", TRIPLES.map((code) => code.toUpperCase()))), language: [written(language), ...[...other].map(([code, usual]) => `${code}>${usual}`)].join("|"),
    script: written(script), own: written(own), mixed: [...mixed].join(" "),
  };
}

function tablesOf(locale: string, currencies: Readonly<Record<string, number>>): LocaleTable {
  const plural = pluralTable(locale);
  return { number: numberTable(locale, currencies), date: dateTable(locale), plural, relative: relativeTable(locale, plural), list: listTable(locale) };
}

function measure(): Measured {
  const currencies: Record<string, number> = {};
  for (const currency of Intl.supportedValuesOf("currency")) currencies[currency] = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? stop(currency);
  return { currencies, locales: Object.fromEntries(LOCALES.map((locale) => [locale, tablesOf(locale, currencies)])) };
}

/** Where two measures are not the same, by the path of each value. */
function differences(one: unknown, two: unknown, path: string): string[] {
  if (typeof one !== "object" || typeof two !== "object" || one === null || two === null) return one === two ? [] : [`${path}: ${JSON.stringify(one)} ${JSON.stringify(two)}`];
  const left = new Map(Object.entries(one)), right = new Map(Object.entries(two));
  return [...new Set([...left.keys(), ...right.keys()])].flatMap((key) => differences(left.get(key), right.get(key), `${path}/${key}`));
}

const measured = measure();
if (process.argv.includes("--measure")) console.log(JSON.stringify(measured));
else {
  if (process.versions["bun"] !== undefined) stop("run it with Node: node --experimental-strip-types scripts/generate/gen-intl-tables.ts");
  for (const [short, whole] of Object.entries(SAME_AS)) {
    const differs = differences(tablesOf(short, measured.currencies), measured.locales[whole], short);
    if (differs.length > 0) stop(`${short} is not ${whole}: ${differs.join("; ")}`);
  }
  const bun = spawnSync("bun", [fileURLToPath(import.meta.url), "--measure"], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (bun.status !== 0) stop(`Bun: ${bun.stderr}`);
  // Bun writes a common space where the ICU has the narrow one.
  const sameSpaces = (text: string): unknown => JSON.parse(text.replaceAll("\u202f", " "));
  for (const said of differences(sameSpaces(JSON.stringify(measured)), sameSpaces(bun.stdout), "")) {
    const currency = /^\/currencies\/(\w+)|\/signs\/(\w+)/.exec(said), code = currency?.[1] ?? currency?.[2];
    // Bun lists money that is no longer used, too.
    if (code !== undefined && !(code in measured.currencies)) continue;
    console.log(`Node and Bun differ, ${said.slice(0, 160)}`);
    if (code !== undefined) delete measured.currencies[code];
  }
  for (const { number } of Object.values(measured.locales)) for (const code of Object.keys(number.signs)) if (!(code in measured.currencies)) delete number.signs[code];
  const list = (value: unknown): string => JSON.stringify(value).replace(/[\u007f-\u00a0\u2000-\u206f]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const digits = [...new Set(Object.values(measured.currencies))].sort().map((count) => `  [${count}, ${list(Object.keys(measured.currencies).filter((code) => measured.currencies[code] === count).join(" "))}],`);
  const head = `/**
 * The languages of \`Intl\`, as \`tables.ts\` explains. ICU ${process.versions["icu"]}, CLDR ${process.versions["cldr"]}.
 * Made by scripts/generate/gen-intl-tables.ts; do not edit by hand.
 * From data of Unicode, Inc. (LICENSE-Unicode.txt in features/string/runtime).
 */`;
  writeFileSync(fileURLToPath(new URL("../../packages/ts-native-compiler/src/features/intl/names-data.ts", import.meta.url)), `${head}
import type { NamesTable } from "./tables.ts";

/** What \`Intl.DisplayNames\` says; in its own file, because it is three times the rest. */
export const NAMES: Readonly<Record<string, NamesTable>> = {
${LOCALES.map((locale) => `  ${list(locale)}: {\n${Object.entries(namesTable(locale)).map(([kind, value]) => `    ${kind}: ${list(value)},\n`).join("")}  },`).join("\n")}
};
`);
  writeFileSync(fileURLToPath(new URL("../../packages/ts-native-compiler/src/features/intl/data.ts", import.meta.url)), `${head}
import type { LocaleTable } from "./tables.ts";

/** The currencies, by how many digits their cents have. */
export const CURRENCIES: readonly (readonly [number, string])[] = [
${digits.join("\n")}
];

/** Short names, which are the same as a language of the list. */
export const SAME_AS: Readonly<Record<string, string>> = ${list(SAME_AS)};

export const LOCALES: Readonly<Record<string, LocaleTable>> = {
${Object.entries(measured.locales).map(([locale, table]) => `  ${list(locale)}: {\n${Object.entries(table).map(([service, value]) => `    ${service}: ${list(value)},\n`).join("")}  },`).join("\n")}
};
`);
}
