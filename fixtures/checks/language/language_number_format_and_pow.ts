// Number::toString (shortest round-trip digits and JavaScript's layout), NaN and
// the infinities in string conversions, and `**`/Math.pow/sqrt/log/exp with the
// ECMAScript rules, against Node. Values here are exact in both (no last-digit
// differences of transcendental functions).
import { console } from "native:console";

function id(value: number): number {
  return value;
}

const numbers = [0.1 + 0.2, 1 / 3, 2 / 3, 123.456, 1e21, 1e-7, 0.000001, 1234567890123456789, 5e-324, 1.7976931348623157e308,
  -0, -1.5, 100, 2 ** 53, 2 ** 53 + 2, 0.1 * 3, 4.35, 1.005, 1e300 * 10, 123e-20, 9.95, 299792458, 6.02214076e23];
for (const value of numbers) console.log("str " + value + " | " + [value].join(","));
console.log(`template ${0.1 + 0.2} ${NaN} ${Infinity} ${-Infinity} ${1e21} ${-1e-7}`);
console.log("joined " + [NaN, Infinity, -Infinity, 0.5, -0, 1e100].join(" "));

// The short decimals, the edges of where 15 digits are enough, and the neighbours of a short decimal, which are not short.
console.log("short " + [5.5, -2.5, 0.8, 9.25, 14.25, -0.001, 0.000123, 0.0000099, 100.25, 0.1 + 0.7, 1.1 * 1.1, 99999999999999.9, 999999999999999.9,
  999999999999999, 1000000000000000.5, 123456789012.345, 0.30000000000000004, 4.35 * 100, 0.000001234567890123].join(" "));

let shift = 0;
while (shift <= 4) {
  console.log("pow " + shift + " " + 256 ** shift + " " + 2 ** id(shift * 10) + " " + 10 ** id(shift) + " " + 3 ** -id(shift) + " " + (-2) ** id(shift));
  shift += 1;
}
console.log("sqrt " + [Math.sqrt(2), Math.sqrt(144), Math.sqrt(0.25), Math.sqrt(1e-300), Math.sqrt(-1), Math.sqrt(-0), id(2) ** 0.5].join(" "));
console.log("log " + [Math.log(1), Math.log(Math.E), Math.log(0), Math.log(-1), Math.log2(1024), Math.log2(0.125), Math.log10(1e-5), Math.log10(1000000)].join(" "));
console.log("exp " + [Math.exp(0), Math.exp(-Infinity), Math.exp(Infinity), Math.exp(800), Math.exp(-800)].join(" "));
console.log("rules " + [id(0) ** -1, id(-0) ** -1, id(-0) ** -2, id(-8) ** (1 / 3), id(1) ** Infinity, id(NaN) ** 0, id(-Infinity) ** 3,
  id(-Infinity) ** -3, id(2) ** 1024, id(2) ** -1074, id(0.5) ** Infinity, id(1.5) ** -Infinity, Math.pow(4, 0.5), Math.pow(-4, 0.5)].join(" "));
console.log(0.1 + 0.2, id(-0), 1e21, 1 / 3, id(2) ** 60, 5e-324);
console.log("LANGUAGE_NUMBER_FORMAT_AND_POW_DONE");
