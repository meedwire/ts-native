// Number.prototype.toString(radix)/toFixed/toPrecision/toExponential against Node: exact
// decimal rounding (half up on the exact value), V8's radix digits, carries, -0 and limits.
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
console.log("LANGUAGE_NUMBER_METHODS_DONE");
