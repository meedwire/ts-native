/** `Intl.DateTimeFormat` and the `toLocale…String(…)` of a `Date`: the options, read when compiling, and what `runtime/date.ts` needs of each language. */
import ts from "typescript";
import { formOf, localesOf, tableOf } from "./locales.ts";
import { choiceOf, IntlProblem, isUndefined, named, optionsOf, type IntlArgument } from "./plan.ts";
import type { DateTable } from "./tables.ts";

/** The values of each field, in the order in which the tables count them. */
const DATE_FIELDS = { weekday: ["", "long", "short", "narrow"], year: ["", "numeric", "2-digit"], month: ["", "numeric", "2-digit", "long", "short", "narrow"], day: ["", "numeric", "2-digit"] } as const;
const TIME_FIELDS = { hour: ["", "numeric", "2-digit"], minute: ["", "numeric", "2-digit"], second: ["", "numeric", "2-digit"] } as const;
const DATE_STYLES = ["", "full", "long", "medium", "short"] as const;
const TIME_STYLES = ["", "medium", "short"] as const;
const OPTIONS = ["dateStyle", "timeStyle", ...Object.keys(DATE_FIELDS), ...Object.keys(TIME_FIELDS), "hour12", "timeZone"];
const WHY: Readonly<Record<string, string>> = {
  timeZoneName: "escreva o nome do fuso no seu texto", hourCycle: "use `hour12: false` para o relógio de 24 horas",
  fractionalSecondDigits: "junte `data.getMilliseconds()`, com `padStart(3, \"0\")`",
};

/** Which fields a call without any has: those of `Intl.DateTimeFormat` and of `toLocaleDateString`, of `toLocaleTimeString` and of `toLocaleString`. */
export type DateDefaults = "Intl" | "date" | "time" | "all";

const placeOf = (values: readonly string[], options: ReadonlyMap<string, ts.Expression>, name: string, of: string): number =>
  options.has(name) ? values.indexOf(choiceOf(options, name, ["", ...values.slice(1)], of)) : 0;

/** The pattern of the day and of the time, joined as the language does. */
function patternOf(table: DateTable, day: number, time: number, isStyle: boolean, clock: number): string {
  const days = isStyle ? table.dayStyles[day - 1] : table.days.split("\n")[day], times = isStyle ? table.timeStyles[clock]?.[time - 1] : table.times[clock]?.split("\n")[time];
  if (day === 0) return times ?? "";
  if (time === 0) return days ?? "";
  const joins = isStyle ? table.styleJoins[day - 1] : table.dayJoins[day];
  return (isStyle ? undefined : table.own[`${day} ${clock} ${time}`]) ?? `${days}${table.joins[Number(joins)]}${times}`;
}

/** The kinds of the parts, as `runtime/date-raw.ts` counts them: the byte before each piece, and after it the letter of the field. */
const KINDS: Readonly<Record<string, string>> = { w: "\u0001", d: "\u0003", b: "\u0004", m: "\u0004", y: "\u0005", h: "\u0006", t: "\u0006", k: "\u0006", i: "\u0007", s: "\u0008", a: "\u000b" };

/** The pattern with the names in it: nothing else of the language goes to the program. */
function lineOf(table: DateTable, pattern: string): string {
  return pattern.replace(/%([wb])(\d)|%(.)|[^%]+/gu, (piece, names: string | undefined, list: string | undefined, letter: string | undefined) => {
    const all = names === "w" ? table.weekdays[Number(list)] : names === "b" ? table.months[Number(list)] : letter === "a" ? table.halves : undefined, field = names ?? letter;
    if (field === undefined) return `\u0002${piece}`;
    return `${KINDS[field.toLowerCase()]}${field}${all === undefined ? "" : all.split("|").map(named).join("")}`;
  });
}

/** The arguments of the runtime: the form, the language, where the clock is (0 here, 1 in UTC, 2 in the zone) and the zone. */
export function readDateFormat(locale: ts.Expression | undefined, written: ts.Expression | undefined, checker: ts.TypeChecker, of: string, defaults: DateDefaults): readonly IntlArgument[] {
  const locales = localesOf(locale, checker, of), options = optionsOf(written, OPTIONS, of, WHY), at = (values: readonly string[], name: string): number => placeOf(values, options, name, of);
  const dayFields = Object.entries(DATE_FIELDS).map(([name, values]) => [at(values, name), values.length] as const), timeFields = Object.entries(TIME_FIELDS).map(([name, values]) => [at(values, name), values.length] as const);
  const count = (fields: readonly (readonly [number, number])[]): number => fields.reduce((sum, [place, size]) => sum * size + place, 0);
  let day = count(dayFields), time = count(timeFields);
  const timeStyle = options.get("timeStyle");
  if (timeStyle !== undefined && ts.isStringLiteralLike(timeStyle) && (timeStyle.text === "full" || timeStyle.text === "long")) {
    throw new IntlProblem(`\`timeStyle: "${timeStyle.text}"\` de ${of} não é suportado no ts-native, porque leva o nome do fuso; use "medium" e escreva o nome do fuso no seu texto`);
  }
  const dayStyle = at(DATE_STYLES, "dateStyle"), style = at(TIME_STYLES, "timeStyle"), isStyle = dayStyle + style > 0;
  if (isStyle && day + time > 0) throw new IntlProblem(`${of} com \`dateStyle\` ou \`timeStyle\` não aceita também os campos (\`year\`, \`hour\`…); escolha um dos dois jeitos`);
  if (style > 0 && defaults === "date" || dayStyle > 0 && defaults === "time") throw new IntlProblem(`${of} não aceita \`${defaults === "date" ? "timeStyle" : "dateStyle"}\`; use \`toLocaleString\``);
  // The year, the month and the day; the hour, the minute and the second: all of them "numeric".
  const usualDay = 1 * 18 + 1 * 3 + 1, usualTime = 9 + 3 + 1;
  if (isStyle) [day, time] = [dayStyle, style];
  else if (defaults === "date" ? day === 0 : defaults !== "time" && day + time === 0) day = usualDay;
  if (!isStyle && (defaults === "time" ? time === 0 : defaults === "all" && count(dayFields) + time === 0)) time = usualTime;
  const clock = choiceOf(options, "hour12", ["", "true", "false"], of);
  const [form, name] = formOf(locales, [""], (one) => {
    const { date } = tableOf(one);
    return [lineOf(date, patternOf(date, day, time, isStyle, (clock === "" ? date.hour12 : clock === "true") ? 0 : 1))];
  });
  const zone = options.get("timeZone");
  if (zone === undefined || isUndefined(zone)) return [form, name, 0, undefined];
  if (ts.isStringLiteralLike(zone) && /^(?:UTC|GMT|Etc\/(?:UTC|GMT))$/.test(zone.text)) return [form, name, 1, undefined];
  return [form, name, 2, { runtime: "__ntsc_intl_zone", args: [zone] }];
}
