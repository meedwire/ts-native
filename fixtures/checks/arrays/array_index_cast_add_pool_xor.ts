import { console } from "native:console";

// `acc + (arr[k] as number)` com `k` variavel: o tipo do lado direito e desconhecido,
// entao a soma testa "e string?" nos dois operandos. O teste de String faz um XOR com
// o kind (5), constante que o arm64 nao codifica como imediato de `eor`; o backend
// pegava um temp do pool para ela e, com o pool esgotado pela leitura indexada,
// recebia o registrador do OPERANDO DIREITO e o sobrescrevia: a soma dava NaN.
const b: number[] = [];
b.push(0);
b.push(0.5);
b.push(1.25);
b.push(7);
let k = 1;

let u = 0;
u = u + (b[k] as number);
console.log("u=" + u);

let v = 0.25;
v = v + (b[k] as number);
console.log("v=" + v);

let w = 0;
w = (b[k] as number) + w;
console.log("w=" + w);

let sum = 0;
let j = 0;
while (j < 4) {
  sum = sum + (b[j] as number);
  j = j + 1;
}
console.log("sum=" + sum);
console.log("pos=" + (sum > 0 ? "1" : "0"));

let acc = 0;
let m = 0;
while (m < 4) {
  acc = acc - (b[m] as number) * 2;
  m = m + 1;
}
console.log("acc=" + acc);
console.log("ARRAY_INDEX_CAST_ADD_POOL_XOR_DONE");
