import { console } from "native:console";

const values: number[] = [
  0.1 + 0.2, 0.1, 0.5, 1.5, -1.5, 3.14159, -2.718281828459045, 1 / 3, 2 / 3, 100.25,
  1e21, 1e20, 123456789012345680000, 1.5e21, 1e-7, 1.5e-7, 0.000001, 0.0000015, 1e-6,
  5e-324, 2.2250738585072014e-308, 1.7976931348623157e308, -1.7976931348623157e308, 4.35, 0.3,
  123456.789, 9007199254740993, 4503599627370497.5, 2 ** 53, 2 ** 70, 2 ** -20, 1e300, 1.2345e-300,
  -0.000123, 12345678901234567890, 0.1 * 3, 1.005, 99.99, 1e15 + 0.5, 123e-20, 5e-7, 1234.5e10,
];
let i = 0;
while (i < values.length) {
  const v = values[i]!;
  console.log(String(v), `${v}`, "" + v);
  i += 1;
}
const nan = 0 / 0;
const inf = 1 / 0;
const negZero = -0;
console.log(String(nan), String(inf), String(-inf), String(negZero), `${negZero}`);
console.log(negZero, 0.5, -0.5);
let acc = "";
let n = 0;
while (n < 200) {
  acc = acc + (n * 0.37) + ",";
  n += 1;
}
console.log(acc);
