// `Intl.PluralRules`, `Intl.RelativeTimeFormat` and `Intl.ListFormat` against Node: the languages, the styles, and the numbers and names where they change.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";
// 1.0005 is written as 1.001, and 0.9995 as 1; whole millions are a category of their own.
const numbers = [0, -0, 1, -1, 2, 3, 4, 5, 11, 12, 13, 21, 22, 23, 100, 101, 111, 112, 1000, 1001, 1e6, 2e6, 1e6 + 1, 0.5, 1.5, 2.5, 1.0004, 1.0005, 0.9995, 0.9994, 1.9995, 1234567.891, NaN, Infinity];
const rules: [string, Intl.PluralRules][] = [
  ["pt-BR", new Intl.PluralRules("pt-BR")], ["pt-PT", new Intl.PluralRules("pt-PT")], ["es", new Intl.PluralRules("es", { type: "cardinal" })],
  ["en", new Intl.PluralRules("en")], ["en ordinal", new Intl.PluralRules("en-US", { type: "ordinal" })], ["pt ordinal", new Intl.PluralRules("pt-BR", { type: "ordinal" })],
];
for (const [name, one] of rules) console.log(`${name}: ${numbers.map((n) => one.select(n)).join(" ")}`);
const units: Intl.RelativeTimeFormatUnit[] = ["second", "minutes", "hour", "days", "week", "months", "quarter", "years"];
const relative: [string, Intl.RelativeTimeFormat][] = [
  ["pt-BR", new Intl.RelativeTimeFormat("pt-BR")], ["pt-BR auto", new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" })],
  ["pt-PT narrow auto", new Intl.RelativeTimeFormat("pt-PT", { numeric: "auto", style: "narrow" })], ["es short auto", new Intl.RelativeTimeFormat("es", { numeric: "auto", style: "short" })],
  ["en", new Intl.RelativeTimeFormat("en", { numeric: "always", style: "long" })], ["en-US narrow auto", new Intl.RelativeTimeFormat("en-US", { style: "narrow", numeric: "auto" })], ["en-GB short", new Intl.RelativeTimeFormat("en-GB", { style: "short" })],
];
const distances = [0, -0, 1, -1, 2, -2, 3, 1.004, 0.004, 1.5, -10, 1000, -1234.5678, 1e6, 1e15];
for (const [name, one] of relative) {
  for (const unit of units) console.log(`${name} ${unit}: ${distances.map((n) => one.format(n, unit)).join(" | ")}`);
  console.log([1, -1234.5].map((n) => one.formatToParts(n, "day").map((part) => (part.type === "literal" ? `literal=${part.value}` : `${part.type}=${part.value}/${part.unit}`)).join(";")).join(" | "));
}
for (const wrong of [NaN, -Infinity]) try { console.log(relative[0]![1].format(wrong, "day")); } catch (error) { console.log(error instanceof RangeError ? error.message : "other"); }
// In Spanish the last name changes the word before it.
const lists: string[][] = [[], ["Ana"], ["Ana", "Bia"], ["Ana", "Bia", "Caio"], ["Ana", "Bia", "Caio", "Davi"], ["padre", "hijo"], ["cobre", "hielo"], ["Ana", "Luis", "Inés"], ["siete", "ocho"], ["7", "8", "11"], ["a", "11 b"], ["a", "110"], ["a", "HOLA"], ["", ""], ["ação", "coração", "日本"]];
const joined: [string, Intl.ListFormat][] = [
  ["pt-BR", new Intl.ListFormat("pt-BR")], ["pt-BR ou", new Intl.ListFormat("pt-BR", { type: "disjunction" })], ["pt-BR unit", new Intl.ListFormat("pt-BR", { type: "unit", style: "narrow" })], ["pt-PT", new Intl.ListFormat("pt-PT", { style: "narrow" })],
  ["es", new Intl.ListFormat("es", { type: "conjunction" })], ["es o", new Intl.ListFormat("es", { type: "disjunction", style: "short" })], ["es unit", new Intl.ListFormat("es", { type: "unit", style: "short" })],
  ["en-US", new Intl.ListFormat("en-US")], ["en-US short", new Intl.ListFormat("en-US", { style: "short" })], ["en-GB", new Intl.ListFormat("en-GB", { type: "disjunction" })],
];
for (const [name, one] of joined) {
  console.log(`${name}: ${lists.map((list) => one.format(list)).join(" | ")}`);
  console.log(one.formatToParts(lists[3]!).map((part) => `${part.type}=${part.value}`).join(";"), JSON.stringify(one.formatToParts(lists[1]!)), one.formatToParts(lists[0]!).length);
}
const people = (count: number, language: "pt-BR" | "en-US"): string => `${count} ${new Intl.PluralRules(language).select(count) === "one" ? "pessoa" : "pessoas"}, ${new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-count, "day")}`;
console.log(people(0, "pt-BR"), people(0, "en-US"), people(1, "en-US"), people(2, "pt-BR"));
console.log(JSON.stringify(new Intl.RelativeTimeFormat("pt-BR").formatToParts(2, "days")));
