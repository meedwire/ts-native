// Unary `+x` / `-x` run ToNumber on a value that is not a number: a string goes
// through StringToNumber (`+" 8 "` is 8, `+"x"` NaN), an array through its join,
// booleans too. Compared with Node.
import { console } from "native:console";

type Loose = string | number | boolean | string[];
function plus(value: Loose): number {
  return +value;
}
function minus(value: Loose): number {
  return -value;
}
const values: Loose[] = ["7", " 8 ", "0x10", "1e3", "", "x", 5, 2.5, true, false, ["9"], [], ["1", "2"]];
console.log(values.map((value: Loose): string => String(plus(value))).join(" "));
console.log(values.map((value: Loose): string => String(minus(value))).join(" "));
const header: string | number = "5";
let contentLength: number | null = null;
contentLength = +header;
console.log(String(contentLength + 1));
