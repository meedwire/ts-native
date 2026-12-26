// Array literal com muitos elementos constantes: o buffer sai de um molde imutavel copiado por memcpy, e so os
// elementos dinamicos sao gravados depois. Cada avaliacao tem que produzir um array NOVO e MUTAVEL (identidade,
// push alem da capacidade, escrita por indice, literal dentro de laco/funcao), com todos os tipos de constante e
// elementos dinamicos misturados. Comparado com o Node.
import { console } from "native:console";
import "native:string";

const ints = [1, 2, 3, 4, 5, 6, 7, 8, -1, -2, 0, 268435455, -268435456];
const mixed: (number | string | boolean | null | undefined)[] = [1, "dois", 3.5, true, false, null, undefined, -0.25, "tres", 1e21, 2147483648];
const nested = [[1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14], ["a", "b", "c", "d", "e", "f", "g"]];

function offset(): number { return 100; }
function withDynamic(a: number, b: string): (number | string)[] {
  return [10, 20, 30, a, 50, 60, b, 80, 90, a + 1];
}

function fresh(): number[] { return [7, 7, 7, 7, 7, 7, 7, 7]; }

// 1) conteudo de todos os tipos
console.log(ints.length, ints.join(","));
console.log(mixed.length, mixed.map((v) => String(v)).join("|"));
console.log(nested.length, nested[0]!.length, nested[2]!.join(""));

// 2) mutacao do array vivo nao toca o molde: uma segunda avaliacao ve o literal original
const first = fresh();
first[0] = 99;
first.push(1, 2, 3);
first.length = 5;
const second = fresh();
console.log(first.join(","), second.join(","), first === second, fresh() === fresh());

// 3) literal dentro de laco: um array por volta, escrita em um nao aparece no outro
const rows: number[][] = [];
for (let i = 0; i < 4; i++) {
  const row = [1, 1, 1, 1, 1, 1, 1, 1];
  row[i] = 100 + i;
  rows.push(row);
}
console.log(rows.map((row) => row.join(",")).join(" / "));

// 4) push alem da capacidade, splice, indice fora do tamanho
const grown = [1, 2, 3, 4, 5, 6, 7, 8];
for (let i = 0; i < 20; i++) grown.push(i * 3);
grown.splice(2, 3);
grown[40] = 5;
console.log(grown.length, grown.slice(0, 12).join(","), grown[39], grown[40]);

// 5) mistura com elementos dinamicos (inclusive chamada de funcao e aritmetica)
const dyn = withDynamic(5, "x");
const dyn2 = withDynamic(offset(), "y");
console.log(dyn.join(","), dyn2.join(","), dyn === dyn2);

// 6) colecao de lixo no meio: o conteudo copiado continua inteiro
const keep: number[][] = [];
for (let i = 0; i < 200; i++) {
  const junk = [i, i, i, i, i, i, i, i, i, i];
  junk[3] = i * 2;
  if (i % 50 === 0) keep.push(junk);
}
let sum = 0;
for (const arr of keep) for (const v of arr) sum += v;
console.log(keep.length, sum, ints[12], mixed[2], mixed[5] === null, mixed[6] === undefined);

// 7) nem todo literal grande e constante: strings e numeros
const words = ["um", "dois", "tres", "quatro", "cinco", "seis", "sete"];
words[1] = "DOIS";
console.log(words.join("-"), words.length, ["um", "dois", "tres", "quatro", "cinco", "seis", "sete"][1]);
