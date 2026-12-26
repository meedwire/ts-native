import { console } from "native:console";
import "native:string";

// Regressao: `t[h + 1 + i * 2]` lia `t[0]`. A leitura de indice computado
// (emitFallbackPropertyRead) pegava o temporario do flag/indice ANTES de
// avaliar a chave; uma chave aninhada dava a volta no pool de temporarios e
// devolvia ao valor da chave o MESMO registrador, e o `isIntValue` sobrescrevia
// a chave. O flag/indice agora mora no registrador de argumento 1. Leituras,
// elemento string com metodo, array de array e laco entram; a saida e a do Node.
const nums: number[] = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const words: string[] = ["a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10"];
const grid: number[][] = [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10], [11]];
const reals = new Float64Array(11);
for (let q = 0; q < 11; q++) reals[q] = q * 1.5;

function read1(t: number[], h: number, i: number): number { return t[h + i * 2 + 1]!; }
function read2(t: number[], h: number, i: number): number { return t[h + 1 + i * 2]!; }
function read3(t: number[], h: number, i: number): number { return t[h + i * 2 - 1]!; }
function read4(t: number[], h: number, i: number): number { return t[(h + 1 + i * 2) | 0]!; }
function read5(t: number[], h: number, i: number): number { return t[i * 2 + 1 + h]!; }
function loop1(t: number[], h: number): number {
  let o = 0;
  for (let i = 0; i < 2; i++) o = o * 100 + t[h + i * 2 + 1]!;
  return o;
}
function loop2(t: number[], h: number): number {
  let o = 0;
  for (let k = 0; k < 3; k++) o += t[h + k * 2 + 1]! + t[h - k * 2 + 5]!;
  return o;
}
function loopStr(t: string[], h: number): string {
  let o = "";
  for (let i = 0; i < 2; i++) o += t[h + i * 2 + 1]! + ",";
  return o;
}
function strLen(t: string[], h: number, i: number): number { return t[h + 1 + i * 2]!.length; }
function strUpper(t: string[], h: number, i: number): string { return t[h + 1 + i * 2]!.toUpperCase(); }
function nested(t: number[][], h: number, i: number): number { return t[h + 1 + i * 2]![0]!; }
function typed(t: Float64Array, h: number, i: number): number { return t[h + 1 + i * 2]!; }
function viaCall(t: number[], h: number, i: number): number {
  const next = (x: number): number => x + 1;
  return t[next(h) + i * 2]!;
}
function write1(t: number[], h: number, i: number): number { t[h + 1 + i * 2] = 99; return t[10]!; }
function write2(t: number[], h: number, i: number): number { t[h + 1 + i * 2] += 5; return t[10]!; }
function write3(t: number[], h: number, i: number): number { t[h + 1 + i * 2]++; return t[10]!; }

console.log("read1 " + read1(nums, 7, 1));
console.log("read2 " + read2(nums, 7, 1));
console.log("read3 " + read3(nums, 7, 1));
console.log("read4 " + read4(nums, 7, 1));
console.log("read5 " + read5(nums, 7, 1));
console.log("loop1 " + loop1(nums, 7));
console.log("loop2 " + loop2(nums, 2));
console.log("loopStr " + loopStr(words, 7));
console.log("strLen " + strLen(words, 7, 1));
console.log("strUpper " + strUpper(words, 7, 1));
console.log("nested " + nested(grid, 7, 1));
console.log("typed " + typed(reals, 7, 1));
console.log("viaCall " + viaCall(nums, 7, 1));
console.log("write1 " + write1(nums, 7, 1));
console.log("write2 " + write2(nums, 7, 1));
console.log("write3 " + write3(nums, 7, 1));

// `length = 0` seguido de push reinicia o array reaproveitado, tambem lido por
// indice computado dentro de laco (o formato do divisor de tokens de decoracao).
const shared: string[] = [];
function split(text: string): number {
  shared.length = 0;
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text.charCodeAt(i) === 32) {
      if (i > start) shared.push(text.substring(start, i));
      start = i + 1;
    }
  }
  return shared.length;
}
function pairs(n: number, h: number): string {
  let o = "";
  for (let i = 0; i < n; i++) o += shared[h + i * 2 + 1]! + ";";
  return o;
}
console.log("split1 " + split("bs 0 1px 2px red lg 90deg") + " " + shared.join("|"));
console.log("pairs1 " + pairs(2, 0));
console.log("split2 " + split("lg a b") + " " + shared.join("|"));
console.log("pairs2 " + pairs(1, 0));
console.log("ARRAY_INDEX_COMPUTED_OPERAND_POOL_DONE");
