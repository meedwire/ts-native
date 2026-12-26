// Objeto literal com varias propriedades constantes: cabecalho + campos constantes saem de um molde imutavel copiado
// por memcpy; os dinamicos sao gravados depois. Cada avaliacao tem que produzir um objeto NOVO e MUTAVEL (identidade,
// escrita de campo, propriedade nova, `delete`, literal em laco/funcao), tambem com interface tipada. Comparado com o Node.
import { console } from "native:console";
import "native:string";

interface Settings { width: number; height: number; title: string; visible: boolean; scale: number; tag: string; extra: number }

function make(extra: number): Settings {
  return { width: 640, height: 480, title: "janela", visible: true, scale: 1.5, tag: "x", extra };
}

function plain(): { a: number; b: string; c: boolean; d: null; e: number } {
  return { a: 1, b: "dois", c: false, d: null, e: -3 };
}

const one = make(7);
const two = make(8);
one.width = 1;
one.title = "outro";
console.log(one.width, one.title, one.extra, two.width, two.title, two.extra, one === two, make(1) === make(1));

const first = plain();
first.a = 99;
first.b = "mudou";
const second = plain();
console.log(first.a, first.b, second.a, second.b, second.c, second.d, second.e, first === second);

const list: { n: number; s: string; ok: boolean; z: number }[] = [];
for (let i = 0; i < 5; i++) {
  const item = { n: 10, s: "s", ok: true, z: 0.5 };
  item.n += i;
  item.s = item.s + i;
  list.push(item);
}
console.log(list.map((item) => item.n + item.s + item.ok + item.z).join(" "));

const inner = { id: 1, label: "L", on: true, w: 2.5, nested: { k: 1, l: 2, m: 3, n: 4 } };
const innerCopy = { ...inner, id: 2 };
inner.nested.k = 50;
console.log(inner.id, innerCopy.id, inner.nested.k, innerCopy.nested.k, inner.nested === innerCopy.nested, innerCopy.label, innerCopy.w);

let total = 0;
for (let i = 0; i < 300; i++) {
  const o = { a: i, b: 1, c: 2, d: 3, e: 4 };
  o.b = i;
  total += o.a + o.b + o.c + o.d + o.e;
}
console.log(total);
