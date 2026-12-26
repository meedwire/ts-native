import { console } from "native:console";

// Fecha o gap de cobertura do commit 3300152 (que so testou inteiros e string
// literal): valores fracionarios (NUMBER boxed), valor lido de outro array, e
// string construida no HEAP.
let failures = 0;

const a: number[] = [];
const b: number[] = [];
let i = 0;
while (i < 300) {
  a.push(i * 0.5);
  b.push(0);
  i = i + 1;
}

a[3] = 1.5 + 2.25;
if ((a[3] as number) !== 3.75) {
  console.log("FAIL frac.direct actual=" + (a[3] as number));
  failures = failures + 1;
}

let j = 0;
let sum = 0;
while (j < 300) {
  b[j] = (a[j] as number) + 0.125;
  sum = sum + (b[j] as number);
  j = j + 1;
}
if ((b[10] as number) !== 5.125) {
  console.log("FAIL frac.fromArray actual=" + (b[10] as number));
  failures = failures + 1;
}
if (sum <= 0) { console.log("FAIL sum"); failures = failures + 1; }

const s: string[] = [];
s.push("a");
s.push("b");
const suffix = sum > 0 ? "1" : "0";
s[0] = "z" + suffix;
if ((s[0] as string) !== "z1") {
  console.log("FAIL heapString actual=" + (s[0] as string));
  failures = failures + 1;
}
if ((s[1] as string) !== "b") { console.log("FAIL neighbor"); failures = failures + 1; }

console.log("failures=" + failures);
console.log("ARRAY_PUSH_ELEMENT_WRITE_FRAC_DONE");
