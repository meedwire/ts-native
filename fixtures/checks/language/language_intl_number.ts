// `Intl.NumberFormat` against Node: each language, style, sign, grouping and notation, the parts, and how a formatter travels through a program (KNOWN_ISSUES §740).
import { console } from "native:console";
import "native:string";
const samples = [0, -0, 0.5, -0.0001, 0.005, 1.005, 2.5, -2.5, 999.995, 999, 1000, -1234.5678, 12345.6785, 99950, 999500, 999999, -1234567.891, 9.95e8, 1e12, 1e15, 1e16, 1e21, 123456789012345680000, 5e-324, NaN, Infinity, -Infinity];
const all: [string, Intl.NumberFormat][] = [
  ["pt-BR", new Intl.NumberFormat("pt-BR")], ["pt-PT", new Intl.NumberFormat("pt-PT")], ["es", new Intl.NumberFormat("es")], ["en-US", new Intl.NumberFormat("en-US")], ["en-GB", new Intl.NumberFormat("en-GB")],
  ["BRL", new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })],
  ["EUR", new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" })],
  ["USD always", new Intl.NumberFormat("es", { style: "currency", currency: "USD", signDisplay: "always" })],
  ["CHF exceptZero", new Intl.NumberFormat("en-US", { style: "currency", currency: "CHF", signDisplay: "exceptZero" })],
  ["JPY", new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY" })],
  ["KWD", new Intl.NumberFormat("es", { style: "currency", currency: "KWD" })],
  ["percent", new Intl.NumberFormat("pt-BR", { style: "percent" })],
  ["percent negative", new Intl.NumberFormat("es", { style: "percent", maximumFractionDigits: 2, signDisplay: "negative" })],
  ["compact pt-BR", new Intl.NumberFormat("pt-BR", { notation: "compact" })],
  ["compact pt-PT", new Intl.NumberFormat("pt-PT", { notation: "compact", compactDisplay: "short" })],
  ["compact es", new Intl.NumberFormat("es", { notation: "compact" })],
  ["compact en-US", new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })],
  ["compact BRL", new Intl.NumberFormat("pt-BR", { notation: "compact", style: "currency", currency: "BRL" })],
  ["digits", new Intl.NumberFormat("pt-BR", { minimumIntegerDigits: 2, maximumFractionDigits: 0, signDisplay: "never" })],
  ["always", new Intl.NumberFormat("es", { minimumIntegerDigits: 5, useGrouping: "always" })],
  ["min2", new Intl.NumberFormat("en-US", { useGrouping: "min2", minimumFractionDigits: 2, maximumFractionDigits: 20 })],
  ["no grouping", new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 6 })],
];
for (const [name, one] of all) {
  console.log(`${name}: ${samples.map(one.format).join(" | ")}`);
  console.log([-1234567.891, 0, -Infinity, NaN].map((n) => one.formatToParts(n).map((part) => `${part.type}=${part.value}`).join(";")).join(" | "));
}
// In a field, in a parameter that may be null, called without `new`, and with a language and a currency known by their types.
class Till {
  readonly money: Intl.NumberFormat;
  constructor(money: Intl.NumberFormat) { this.money = money; }
  show(value: number): string { return this.money.format(value); }
}
const maybe = (one: Intl.NumberFormat | null): string => one?.format(12) ?? "none";
type Language = "pt-BR" | "en-US";
type Currency = "BRL" | "USD";
const price = (language: Language, currency: Currency, value: number): string => new Intl.NumberFormat(language, { style: "currency", currency }).format(value);
console.log(new Till(all[5]![1]).show(-12.5), maybe(null), maybe(Intl.NumberFormat("pt-BR")), price("pt-BR", "USD", 1.5), price("en-US", "BRL", 1.5));
// The same text as `toLocaleString`, which has the same formatter behind it.
console.log(samples.every((n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) === all[5]![1].format(n)));
const digits = (minimumFractionDigits: number, maximumFractionDigits: number): string => {
  try { return new Intl.NumberFormat("en-US", { minimumFractionDigits, maximumFractionDigits }).format(1.23456); } catch (error) { return error instanceof RangeError ? "RangeError" : "other"; }
};
console.log(digits(0, 2), digits(4, 8), digits(3, 2), digits(-1, 2), digits(0, 101), digits(0, NaN));
const kind: Intl.NumberFormatPartTypes | undefined = all[5]![1].formatToParts(1)[0]?.type;
console.log(kind);
