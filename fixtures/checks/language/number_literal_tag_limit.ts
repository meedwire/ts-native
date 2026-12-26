import { console } from "native:console";

// Literais inteiros no limite do payload taggeado (2^60 em 64 bits): 1152921504606846976 (= 2^60)
// saia com o sinal trocado porque `2 ** 60 - 1` nao e um double e o teste de faixa o aceitava.

const p60 = 1152921504606846976;
const n60 = -1152921504606846976;
const p61 = 2305843009213693952;
const nearP60 = 1152921504606846975;
const arr: number[] = [1152921504606846976, 576460752303423488, -1152921504606846976, 2305843009213693952];
const pow = 2 ** 60;

console.log("lit " + p60 + " " + n60 + " " + p61 + " " + nearP60);
console.log("arr " + arr[0] + " " + arr[1] + " " + arr[2] + " " + arr[3]);
console.log("cmp " + (p60 === pow) + " " + (p60 > 0) + " " + (n60 < 0) + " " + (arr[0] === p60) + " " + (p60 + 1 === p60) + " " + (p60 * 2 === p61));
console.log("ops " + (p60 - 1) + " " + (p60 / 2) + " " + (arr[1] + arr[1]) + " " + (n60 * 2) + " " + Math.abs(n60));
