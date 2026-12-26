import { console } from "native:console";

// O padrao exato que a materializacao da translacao de scroll precisa:
// escrita indexada num array que e CAMPO de um objeto com shape
// (__ntui_commands.xs[i] = ...), com indice dinamico e valor fracionario.
// Diferente de fixtures/checks/arrays/array_push_element_write.ts, que so cobre
// arrays LOCAIS. Se isto falhar, a materializacao por escrita direta e inviavel.
let failures = 0;

function expectNum(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

const holder = { xs: [] as number[], ys: [] as number[], count: 0 };
let i = 0;
while (i < 6) {
  holder.xs.push(i * 10);
  holder.ys.push(i * 100);
  i = i + 1;
}
holder.count = 6;

// escrita indexada com indice literal
holder.xs[1] = 99;
expectNum("literal.index", holder.xs[1] as number, 99);

// indice dinamico
let j = 2;
holder.xs[j] = 77;
expectNum("dynamic.index", holder.xs[2] as number, 77);

// read-modify-write com fracionario (o caso da translacao: base + offset)
let k = 3;
holder.ys[k] = (holder.ys[k] as number) + 0.5;
expectNum("frac.rmw", holder.ys[3] as number, 300.5);

// loop de translacao, exatamente como a materializacao faria
const offset = -71.25;
let t = 0;
while (t < 6) {
  holder.ys[t] = (holder.ys[t] as number) + offset;
  t = t + 1;
}
expectNum("translated.0", holder.ys[0] as number, -71.25);
expectNum("translated.3", holder.ys[3] as number, 229.25);
expectNum("translated.5", holder.ys[5] as number, 428.75);

// os vizinhos nao foram corrompidos
expectNum("neighbor.xs0", holder.xs[0] as number, 0);
expectNum("neighbor.xs5", holder.xs[5] as number, 50);
expectNum("count.intact", holder.count, 6);

console.log("failures=" + failures);
console.log("OBJECT_FIELD_ARRAY_ELEMENT_WRITE_DONE");
