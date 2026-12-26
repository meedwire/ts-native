// Whole numbers as text in a program that never makes a fraction, so the runtime writes them without the formatter of `native:string`.
import { console } from "native:console";
import "native:string";
const numbers: number[] = [0, 1, 9, 10, 99, 100, 12345, -1, -10, -98765, 999999999999, 9007199254740991, -9007199254740991];
let out = "";
for (const n of numbers) out += "[" + n + "]";
console.log(out);
console.log(0, -7, 1234567);
let size = 0;
for (let at = -70000; at < 70000; at += 1) size += ("" + at).length;
console.log(size);
console.log("LANGUAGE_NUMBER_INTEGER_TEXT_DONE");
