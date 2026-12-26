import "native:string";
import { console } from "native:console";

// `mergeDefaultValues` da tabela de padroes do UA: `{}` do tipo `Record<string, V> & { campos opcionais }` recebe
// as chaves por escrita dinamica num laco e tem que devolve-las, por chave e por campo (KNOWN_ISSUES §316).
type V = { kind: string; n: number };
type Defaults = Record<string, V> & { display?: V; color?: V };
const order = ["display", "color", "gap", "width"] as const;

function merge(skip: number): Defaults {
  const out: Defaults = {};
  let i = 0;
  while (i < order.length) {
    const property = order[i]!;
    if (i !== skip) out[property] = { kind: "k" + i, n: i * 10 };
    i += 1;
  }
  return out;
}

const all = merge(-1);
let count = 0;
let i = 0;
while (i < order.length) {
  const property = order[i]!;
  const value = all[property];
  if (value !== undefined) {
    count += 1;
    console.log(property + " " + value.kind + " " + value.n);
  }
  i += 1;
}
console.log("count " + count);
console.log("display " + (all.display !== undefined) + " color " + (all.color !== undefined));
const partial = merge(1);
console.log("partial color " + (partial.color !== undefined) + " gap " + (partial["gap"] !== undefined));
