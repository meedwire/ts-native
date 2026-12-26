import { console } from "native:console";

// Codigo dominado por INTEIROS com a lane sem exigir fracao estatica: aritmetica, estouro de 2^53/2^60, `|0`, `>>>`,
// divisao e modulo inteiros, comparacao. O resultado tem de ser o do Node (e o mesmo com a lane desligada).

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

interface Pair { a: number; b: number }

function sum3(p: Pair, q: Pair): number { return p.a + q.b + p.b * q.a; }
function mix(a: number, b: number, c: number): number { return a * b + c * a - b * c; }
function loopSum(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) total = total + i * 3 - (i + 1);
  return total;
}
function bits(a: number, b: number): number { return ((a | 0) + (b | 0)) | 0; }
function ushr(a: number, b: number): number { return (a >>> b) + (a >>> 0); }
function intDiv(a: number, b: number): number { return Math.floor(a / b) * b + (a % b); }
function cmp(a: number, b: number, c: number): string { return "" + (a + b < c * 2) + (a * a >= b) + (a - b === c); }
function big(a: number): number { return a * a * a - a * a + a; }

function main(): void {
  const p: Pair = { a: 7, b: 11 };
  const q: Pair = { a: 13, b: 17 };
  console.log("sum3", show(sum3(p, q)), show(sum3(q, p)), show(sum3({ a: -3, b: 5 }, { a: 2, b: -7 })));
  console.log("mix", show(mix(3, 4, 5)), show(mix(-3, 4, -5)), show(mix(0, 0, 0)), show(mix(-0, 1, 1)));
  console.log("loop", show(loopSum(10)), show(loopSum(1000)), show(loopSum(0)));
  console.log("bits", show(bits(2147483647, 1)), show(bits(-1, -1)), show(bits(4294967296, 5)), show(bits(1.9, -1.9)));
  console.log("ushr", show(ushr(-1, 1)), show(ushr(5, 33)), show(ushr(4294967295, 31)));
  console.log("div", show(intDiv(17, 5)), show(intDiv(-17, 5)), show(intDiv(17, -5)), show(intDiv(5, 0)), show(intDiv(0, 5)));
  console.log("cmp", cmp(1, 2, 3), cmp(5, 5, 0), cmp(-1, -2, 1), cmp(2147483647, 1, 1073741824));
  console.log("p53", show(9007199254740991 + 1), show(9007199254740992 + 1), show(9007199254740993 * 3), show(big(2097152)), show(big(-2097152)));
  console.log("p60", show(1152921504606846976 + 1), show(1152921504606846975 + 1), show(1152921504606846976 * 2), show(2 ** 60 - 1));
  console.log("mul", show(4294967296 * 4294967296), show(65536 * 65536 * 65536), show(-2147483648 * -1), show(3037000500 * 3037000500));
}

main();
