// The text of a number read back: the nearest double, ties to even, by every reader (Number, unary +, parseFloat, parseInt, JSON.parse).
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

const words = new Uint32Array(2);
const double = new Float64Array(words.buffer);

function bits(value: number): string {
  double[0] = value;
  return words[1]!.toString(16).padStart(8, "0") + words[0]!.toString(16).padStart(8, "0");
}

function readers(text: string): string {
  const all = [Number(text), +text, parseFloat(text + "px"), JSON.parse<number[]>("[" + text + "]")[0]!].map(bits);
  return all.every((one) => one === all[0]) ? all[0]! : "differ " + all.join(" ");
}

const texts = [
  // Integers around 2^53, where doubles stop holding every integer.
  "9007199254740991", "9007199254740992", "9007199254740993", "9007199254740995", "-9007199254740993", "12345678901234567890",
  // 16 and 17 digits.
  "0.30000000000000004", "123.45600000000002", "1.2345678901234567", "3.141592653589793", "0.1", "1.1", "4.35", "123.456", "1.005",
  "1.2345678901234567e-300", "179769313486231570000000000000000000000e270", "8.5e22", "1e23", "9.5e-23", "7.0420557077594588669e-10",
  // The ends: the smallest normal and its neighbours, the smallest double and half of it, the largest and what goes past it.
  "2.2250738585072011e-308", "2.2250738585072014e-308", "2.2250738585072012e-308", "4.9406564584124654e-324", "5e-324", "2.4703282292062327e-324",
  "2.4703282292062328e-324", "1.7976931348623157e308", "1.7976931348623158e308", "1.7976931348623159e308", "1e309", "1e-400", "0e999999", "-0", "-0.0e5",
  "1e99999999999999999999", "1e-99999999999999999999",
  // Exact ties, and the same with one more digit far away.
  "9007199254740993.0000000000000000000000000000000000001", "9007199254740992.9999999999999999999999999999999999999",
  "1.00000000000000011102230246251565404236316680908203125", "1.00000000000000011102230246251565404236316680908203124",
  "1.00000000000000011102230246251565404236316680908203126", "1.00000000000000033306690738754696212708950042724609375",
  "0.500000000000000166533453693773481063544750213623046875",
];
for (const text of texts) console.log(text, readers(text));

// The middle of two doubles written in full (2^-1075 has 751 digits), and zeros that count for nothing.
function halfPower(exponent: number): string {
  const digits = [5];
  for (let step = 1; step < exponent; step++) {
    let carry = 0;
    for (let at = 0; at < digits.length; at++) {
      const half = carry * 10 + digits[at]!;
      digits[at] = half >> 1;
      carry = half & 1;
    }
    digits.push(carry * 5);
  }
  return digits.join("");
}
const tie = "0." + halfPower(1075);
console.log(tie.length, readers(tie), readers(tie + "0".repeat(200)), readers(tie + "0".repeat(200) + "1"));
console.log(readers("0." + "0".repeat(500) + "123e501"), readers("123" + "0".repeat(500) + "e-500"), readers("9".repeat(309)), readers("1" + "0".repeat(308)));
console.log(readers("1." + "0".repeat(15) + "1" + "0".repeat(100000)), readers("0." + "3".repeat(100000)));

// parseInt and the prefixed literals round once too.
console.log(bits(parseInt("9007199254740993")), bits(parseInt("9007199254740993.9")), bits(parseInt("-123456789012345678901234567890 x")));
console.log(bits(parseInt("20000000000001", 16)), bits(parseInt("20000000000003", 16)), bits(Number("0x20000000000001")), bits(Number("0x200000000000010000000000000001")));
console.log(bits(Number("0b" + "1".repeat(54))), bits(Number("0o" + "7".repeat(30))), bits(Number("0x" + "f".repeat(256))), bits(Number("0x" + "f".repeat(255))), bits(parseInt("9".repeat(400))));
console.log(parseInt("12px"), parseInt("z", 36), parseInt("z", 35), parseInt(""), Number("0x"), Number("0b12"), Number("0x1g"), Number("1e"), Number("1e+"), parseFloat("1e+x"), Number("."), Number("5."), Number(".5"));

// Every double that is written comes back, and random digits read alike.
let seed = 2463534242;
function next(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  seed >>>= 0;
  return seed;
}
let lost = 0, count = 0, sum = 0;
while (count < 3000) {
  words[0] = next();
  words[1] = next();
  const value = double[0]!;
  if (value - value !== 0) continue;
  count += 1;
  const text = String(value);
  if (Number(text) !== value || parseFloat(text) !== value || JSON.parse<number[]>("[" + text + "]")[0] !== value) lost += 1;
}
for (let round = 0; round < 3000; round++) {
  const size = 1 + (next() % 5);
  let text = "" + (1 + (next() % 9));
  for (let part = 0; part < size; part++) text += next();
  const at = 1 + (next() % text.length);
  text = text.slice(0, at) + "." + text.slice(at) + "0e" + ((next() % 660) - 330);
  double[0] = Number(text);
  sum = (sum * 31 + words[0]! + words[1]!) % 4294967296;
}
console.log(count, lost, sum);
