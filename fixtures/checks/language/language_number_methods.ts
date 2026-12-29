// Number.prototype.toString(radix)/toFixed/toPrecision/toExponential against Node: exact
// decimal rounding (half up on the exact value), V8's radix digits, carries, -0 and limits.
import "native:string";
import { console } from "native:console";
function id(v: number): number { return v; }
const values = [0, 1.005, 123.456, -1.5, 0.000001234, 1e21, 255, 3.14159, 1e-7, 2.5, 0.5, -0.0001, 99.995];
for (const v of values) {
  console.log([v.toFixed(2), v.toFixed(0), v.toPrecision(3), v.toExponential(2), v.toExponential(), id(v).toString(16), v.toString(2), v.toString(36), v.toString()].join(" | "));
}
console.log((255).toString(16), (0.1).toString(3), (-255).toString(2), (1e21).toFixed(2), (12345.6789).toPrecision(2), (0).toPrecision(3), (0).toExponential(2));
try {
  (1).toFixed(101);
} catch (error) {
  console.log("toFixed range " + (error instanceof RangeError));
}
try {
  (1).toString(1);
} catch (error) {
  console.log("radix range " + (error instanceof RangeError));
}
// The short way of toFixed and the exact one: halves that are exact, halves that only look like it, and the numbers of a till.
let sum = 0;
const mix = (text: string): void => { for (let i = 0; i < text.length; i++) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0; };
for (const v of [0.5, 1.5, 2.5, 1.005, 1.255, 8.345, 9.995, 99.995, 0.045, 0.000001, 999999999999999, 1e15, 1e20, 123456789012345.67, 0.1 + 0.2, 5e-324]) {
  for (let places = 0; places < 21; places++) mix(v.toFixed(places) + (-v).toFixed(places));
}
for (let i = 1; i < 20000; i += 7) mix((i / 100).toFixed(2) + (i / 8).toFixed(i % 4) + (i * 0.37).toFixed(1) + (i / 1000) + (i * 1.1));
console.log(sum, (2.5).toFixed(0), (1.005).toFixed(2), (1.45).toFixed(1), (-0.0001).toFixed(2), (24.9).toFixed(2));
console.log("LANGUAGE_NUMBER_METHODS_DONE");
