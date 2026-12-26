/**
 * save-elim (pos-passe arm64): temporarios vivos ATRAVES de chamada tem que sobreviver; os mortos sao
 * dispensados. Operandos de expressao esperam por chamadas nao-inlinaveis (lacos), objetos lidos antes e depois,
 * e valores usados so no ramo de uma condicional posterior. Qualquer registrador vivo dado como morto muda a soma.
 */
import "native:string";
import { console } from "native:console";

interface Pt { x: number; y: number; tag: string }

function spin(n: number): number {
  let acc = 1;
  let i = 0;
  while (i < n) {
    acc = (acc * 31 + i) % 1000003;
    i += 1;
  }
  return acc;
}
function mk(i: number): Pt { return { x: i, y: i * 2, tag: "p" + i }; }
function tagLen(p: Pt): number { return p.tag.length + spin(3); }

function operands(a: number, b: number, c: number, d: number): number {
  // a, b, c ficam vivos enquanto spin() roda; d so e lido depois da ultima chamada
  return a * 3 + spin(a) * b + spin(b) * c + spin(c) + d * 7 - a;
}
function objects(i: number): number {
  const p = mk(i);
  const q = mk(i + 1);
  const left = p.x + p.y;
  const mid = tagLen(p) + tagLen(q);
  return left * 100 + mid + q.x + q.y + p.tag.length + q.tag.length;
}
function deadAfter(i: number): number {
  const waste = i * 17 + 3;
  const used = spin(waste % 50);
  const waste2 = waste + used;
  return spin(i % 7) + (waste2 > 0 ? 1 : 0);
}
function branchOnly(i: number): string {
  const s = "k" + i;
  const n = spin(i % 9);
  if (n % 2 === 0) return s + ":" + n;
  return "odd:" + n;
}
function chained(a: number): number {
  return spin(a) + spin(a + 1) * spin(a + 2) - spin(a + 3) + a;
}

let total = 0;
let text = "";
let i = 0;
while (i < 40) {
  total += operands(i, i + 1, i + 2, i + 3) % 100000;
  total += objects(i);
  total += deadAfter(i);
  total += chained(i) % 10000;
  if (i % 8 === 0) text = text + branchOnly(i) + ";";
  i += 1;
}
console.log("total=" + total);
console.log("text=" + text);
console.log("CODEGEN_SAVE_ELIM_LIVE_ACROSS_CALL_DONE");
