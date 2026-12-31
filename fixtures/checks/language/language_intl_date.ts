// `Intl.DateTimeFormat` and the `toLocale…String` of a `Date` against Node: the languages, the styles and the fields, and the clock of a zone by its name.
import { console } from "native:console";
import { Date } from "native:date";
import "native:string";
// The turn of the year, the 29th of February, midnight and noon, both sides of a change of clock in New York (10/03 and 03/11/2024) and in São Paulo
// (04/11/2018 and 17/02/2019), before 1970, and the last year before the year 1.
const samples = [
  Date.UTC(2023, 11, 31, 23, 59, 59, 999), Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 29, 12), Date.UTC(2024, 2, 10, 6, 59, 59), Date.UTC(2024, 2, 10, 7), Date.UTC(2024, 10, 3, 5, 59, 59), Date.UTC(2024, 10, 3, 6),
  Date.UTC(2018, 10, 4, 2, 59, 59), Date.UTC(2018, 10, 4, 3), Date.UTC(2019, 1, 17, 1, 59, 59), Date.UTC(2019, 1, 17, 2), 0, -1, 951825600000, 32535216000000,
];
const all: [string, Intl.DateTimeFormat][] = [
  ["pt-BR", new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" })],
  ["full short, Sao_Paulo", new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Sao_Paulo" })],
  ["short medium, Sao_Paulo", new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo" })],
  ["medium, New_York", new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "America/New_York" })],
  ["long pt-PT", new Intl.DateTimeFormat("pt-PT", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })],
  ["full es", new Intl.DateTimeFormat("es", { dateStyle: "full", timeStyle: "medium", hour12: true, timeZone: "America/New_York" })],
  ["short en-GB", new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeZone: "UTC" })],
  ["month year", new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })],
  ["day month", new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })],
  ["weekday", new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "UTC" })],
  ["all fields", new Intl.DateTimeFormat("en-US", { weekday: "short", year: "2-digit", month: "narrow", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" })],
  ["hour12 pt-BR", new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" })],
  ["hour en-US", new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "America/New_York" })],
  ["distance", new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "+05:30" })],
];
for (const [name, one] of all) {
  console.log(`${name}: ${samples.map(one.format).join(" | ")}`);
  console.log([samples[0]!, samples[2]!].map((at) => one.formatToParts(at).map((part) => `${part.type}=${part.value}`).join(";")).join(" | "));
}
console.log([-62135596800000, -62135596800001, -8640000000000000, 8640000000000000].map(all[0]![1].format).join(" | "));

const day = new Date(Date.UTC(2024, 6, 9, 15, 4, 5));
console.log(day.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }), day.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" }), day.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }), day.toLocaleString("en-US", { timeZone: "UTC" }));
console.log(day.toLocaleDateString("es", { hour: "2-digit", timeZone: "UTC" }), day.toLocaleTimeString("en-US", { month: "short", timeZone: "UTC" }), day.toLocaleTimeString("pt-PT", { timeStyle: "short", timeZone: "UTC" }), new Date(NaN).toLocaleDateString("pt-BR"));
// The clock of the machine, whatever it is: the same that the `Date` answers.
const two = (value: number): string => String(value).padStart(2, "0");
console.log(samples.every((at) => { const here = new Date(at); return new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "medium" }).format(here) === `${two(here.getDate())}/${two(here.getMonth() + 1)}/${here.getFullYear()}, ${two(here.getHours())}:${two(here.getMinutes())}:${two(here.getSeconds())}`; }));
// A date, a number, or one of them; read as a function it is always the same one; and without a value it is now.
const short = all[2]![1], either = (at: number | Date): string => short.format(at), days = [day, new Date(0)];
console.log(short.format(day), either(day), either(0), days.map(short.format).join(), short.format === short.format, short.formatToParts(day).length, new Intl.DateTimeFormat("pt-BR").format() === new Date().toLocaleDateString("pt-BR"));
const inZone = (timeZone: string | undefined): string => {
  try { return new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone }).format(day); } catch (error) { return error instanceof RangeError ? error.message : "other"; }
};
console.log(inZone("America/Manaus"), inZone("Asia/Kolkata"), inZone("Etc/UTC"), inZone("-0330"), inZone("America/Nowhere"), inZone("../../etc/passwd"), inZone(""), inZone("America"), inZone(undefined) === day.toLocaleTimeString("pt-BR", { timeStyle: "short" }));
try { short.format(NaN); } catch (error) { console.log(error instanceof RangeError); }
