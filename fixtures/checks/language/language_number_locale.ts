// Number.prototype.toLocaleString in the languages and currencies of the runtime: grouping (Portugal only from five digits on), signs, rounding on the
// shortest digits, limits of digits, not finite numbers, -0. Compared with Node.
import { console } from "native:console";
import "native:string";

const samples = [0, -0, 0.5, -0.0001, 1.005, 2.5, -2.5, 999, 999.9995, 1000, 1234.5, -1234.5678, 12345.6785, 1234567.891, 1e21, 5e-324, 123456789012345680000, NaN, Infinity, -Infinity];
type Language = "pt-BR" | "pt-PT" | "en-US" | "en-GB";
const languages: Language[] = ["pt-BR", "pt-PT", "en-US", "en-GB"];
type Currency = "BRL" | "USD" | "EUR" | "GBP" | "JPY" | "ARS" | "CLP" | "MXN" | "CAD" | "AUD" | "CNY" | "CHF" | "PYG" | "UYU" | "PEN" | "BOB" | "INR" | "KRW" | "NZD";
const currencies: Currency[] = ["BRL", "USD", "EUR", "GBP", "JPY", "ARS", "CLP", "MXN", "CAD", "AUD", "CNY", "CHF", "PYG", "UYU", "PEN", "BOB", "INR", "KRW", "NZD"];
for (const language of languages) {
  console.log(language);
  console.log(samples.map((n) => n.toLocaleString(language)).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { style: "currency", currency: "BRL" })).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { style: "percent" })).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { maximumFractionDigits: 0 })).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { useGrouping: false })).join(" | "));
  console.log(samples.map((n) => n.toLocaleString(language, { useGrouping: true, minimumFractionDigits: 5 })).join(" | "));
  for (const currency of currencies) console.log([1234.565, -12, 1234567.5].map((n) => n.toLocaleString(language, { style: "currency", currency })).join(" | "));
}
console.log(`${(1234.5).toLocaleString("pt")} ${(1234.5).toLocaleString("en")} ${(0.256).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })}`);
console.log(`${(1.5).toLocaleString("en", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} ${(1).toLocaleString("en", { style: "currency", currency: "JPY", minimumFractionDigits: 1 })}`);
function digits(minimumFractionDigits: number | undefined, most: number | undefined): string {
  try { return (1.23456).toLocaleString("en-US", { minimumFractionDigits, maximumFractionDigits: most }); } catch (e) { return e instanceof RangeError ? "RangeError" : "other"; }
}
console.log([digits(2, 1), digits(101, undefined), digits(undefined, NaN), digits(-1, undefined), digits(undefined, 2.9), digits(undefined, undefined), digits(6, undefined), digits(undefined, 1)].join(" "));
// Many sizes and roundings, as one number: the digits come from the number, never from a table.
let seed = 12345, hash = 0;
function chance(): number { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
function mix(text: string): void { for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 1000000007; }
const scales = [1e-9, 1e-6, 0.001, 0.01, 1, 10, 1000, 1e5, 1e9, 1e14, 1e16, 1e21, 1e30, 1e300];
for (let i = 0; i < 700; i++) {
  const x = (chance() - 0.5) * scales[i % 14]!, cents = Math.round(x * 100) / 100, least = i % 4, most = i % 7;
  for (const n of [x, cents, Math.round(x), cents + 0.005, 0.1 * (i % 100) + 0.2]) {
    mix(n.toLocaleString("pt-BR")); mix(n.toLocaleString("en-US", { minimumFractionDigits: least, maximumFractionDigits: least + most }));
    mix(n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })); mix(n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" }));
    mix(n.toLocaleString("en-US", { style: "percent", maximumFractionDigits: most }));
  }
}
console.log(hash);
for (const n of [NaN, Infinity, -Infinity, 5e-324, 1.7976931348623157e308, 999.9995, 0.0005]) {
  console.log(`${n.toLocaleString("pt-BR")} ${n.toLocaleString("en-US", { style: "currency", currency: "CHF", minimumFractionDigits: 20, maximumFractionDigits: 30 })} ${n.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`);
}
