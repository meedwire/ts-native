// String.fromCharCode / String.fromCodePoint: ASCII, multibyte, several
// arguments, a surrogate pair, a lone surrogate (U+FFFD in UTF-8) and the
// RangeError of an invalid code point. Compared with Node.
import { console } from "native:console";
import "native:string";

console.log(String.fromCharCode(72, 105) + "|" + String.fromCharCode() + "|");
console.log(String.fromCharCode(0xe9) + " " + String.fromCharCode(0x20ac) + " " + String.fromCharCode(0xd83d, 0xde00));
console.log(String.fromCharCode(0xd800) + "|" + String.fromCharCode(65 + 0x10000));
console.log(String.fromCodePoint(0x41, 0xe9, 0x20ac, 0x1f600));
let codes = "";
for (let code = 30; code < 35; code++) codes = codes + "[" + String.fromCodePoint(code) + "]";
console.log(codes);
try {
  String.fromCodePoint(0x110000);
} catch (error) {
  console.log(error instanceof RangeError ? "RangeError " + (error as RangeError).message : "other");
}
try {
  String.fromCodePoint(1.5);
} catch (error) {
  console.log(error instanceof RangeError ? "RangeError " + (error as RangeError).message : "other");
}
