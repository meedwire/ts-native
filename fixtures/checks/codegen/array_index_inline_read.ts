import { console } from "native:console";

// Leitura inline de obj[i]: indice calculado, fora do limite, negativo, nao-array,
// array que cresce no laco e elemento de objeto lido via indice. (Regressao: a 1a versao
// do inline perdia o indice em registrador de scratch e lia o slot errado.)
type Pair = { a: number; b: number };
const nums: number[] = [];
const pairs: Pair[] = [];
let i = 0;
while (i < 50) {
  nums.push(i * 3);
  pairs.push({ a: i, b: i + 1 });
  i += 1;
}
let sum = 0;
let j = 0;
while (j < 200) {
  const k = (j * 7) % 53;
  const v = nums[k];
  if (v !== undefined) sum += v;
  const p = pairs[k];
  if (p !== undefined) sum += p.a + p.b;
  j += 1;
}
const grow: number[] = [];
let g = 0;
let acc = 0;
while (g < 30) {
  grow.push(g);
  acc += grow[g] + grow[g - 1 + 1] + (grow[g + 1] === undefined ? 1 : 0);
  g += 1;
}
const neg = -1;
const holder: { 0: number } = { 0: 9 };
console.log("sum=" + sum + " acc=" + acc + " neg=" + nums[neg] + " oob=" + nums[50] + " len=" + nums[nums.length - 1] + " obj=" + holder[0]);
