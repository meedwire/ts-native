// Dobra em compilacao: unario e binario sobre literais numericos (`-1`, `-0.5`, `+3`, `~5`, `!0`, `2 * 3 + 1`,
// `1 << 31`, `5 % -3`). O resultado tem que ser o do ECMAScript, inclusive o sinal do zero e o que NAO dobra
// (divisao por zero, NaN) e segue em tempo de execucao. Comparado com o Node.
import { console } from "native:console";
import "native:string";

const neg = -1;
const negFrac = -0.5;
const pos = +3;
const negZero = -0;
const posZero = 0;
const prod = 2 * 3 + 1;
const sub = 10 - 25;
const quo = 7 / 2;
const mod = 5 % -3;
const modNeg = -5 % 3;
const shl = 1 << 31;
const shr = -16 >> 2;
const ushr = -1 >>> 0;
const band = 0xff & -2;
const bor = 8 | 3;
const bxor = 6 ^ 3;
const bnot = ~5;
const bnotNeg = ~-1;
const notZero = !0;
const notOne = !1;
const big = 2147483647 + 1;
const huge = 1e308 * 10;
const nan = 0 / 0;
const doubleNeg = - -4;
const mixed = -1 + 8 * -2;
const zeroTimesNeg = 0 * -1;

function sign(v: number): string {
  return v === 0 ? (1 / v < 0 ? "-0" : "+0") : String(v);
}

console.log(neg, negFrac, pos, sign(negZero), sign(posZero));
console.log(prod, sub, quo, mod, modNeg);
console.log(shl, shr, ushr, band, bor, bxor);
console.log(bnot, bnotNeg, notZero, notOne);
console.log(big, huge, nan, doubleNeg, mixed, sign(zeroTimesNeg));

let counter = 0;
const items: number[] = [-1, -2, -3];
items.push(-4);
for (const item of items) counter += item;
console.log(counter, items.length, items[0] === -1, -items[1], -counter);
