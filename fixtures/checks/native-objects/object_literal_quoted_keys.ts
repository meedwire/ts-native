import { console } from "native:console";

// Regressao: a chave de um literal com ASPAS era baixada com o texto FONTE
// (getText()), entao `{ "/": x }` guardava a chave `"/"` (3 chars) enquanto
// `o["/"]` procura `/` (1 char). Nunca casava e a leitura devolvia undefined
// SILENCIOSAMENTE — qualquer dicionario com barra, hifen, espaco ou digito
// lia vazio. Bloqueava o `routeSlots` do ts-native-ui (chaves sao rotas).
let failures = 0;

function expectNum(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

function expectStr(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

const dict = {
  "/": 11,
  "/method": 22,
  plain: 33,
  "quoted-identifier": 44,
  "with space": 55,
  "": 66,
  "0": 77,
  9: 88,
  "quoted": 99,
};

expectNum("barra", dict["/"], 11);
expectNum("barra-nome", dict["/method"], 22);
expectNum("identificador", dict.plain, 33);
expectNum("hifen", dict["quoted-identifier"], 44);
expectNum("espaco", dict["with space"], 55);
expectNum("vazia", dict[""], 66);
expectNum("digito-string", dict["0"], 77);
expectNum("digito-numerico", dict[9], 88);

// Chave com aspas que TAMBEM e identificador valido: as duas sintaxes de
// leitura tem que enxergar o mesmo slot.
expectNum("aspas-ponto", dict.quoted, 99);
expectNum("aspas-colchete", dict["quoted"], 99);

// O caso que quebrava o roteador: valor FUNCAO sob chave nao-identificadora.
// Sem o fix isto virava "attempted to call non-function".
const slots = {
  "/": (): string => "home",
  "/sales": (): string => "sales",
};
expectStr("slot-home", slots["/"](), "home");
expectStr("slot-sales", slots["/sales"](), "sales");

// Metodo declarado com nome entre aspas (mesmo ramo do lowering).
const withMethod = {
  "my-method"(): number {
    return 123;
  },
};
expectNum("metodo-hifen", withMethod["my-method"](), 123);

// Escrita tambem precisa alcancar o mesmo slot que a leitura.
const mutable = { "a/b": 1 };
mutable["a/b"] = 2;
expectNum("escrita-barra", mutable["a/b"], 2);

console.log("failures=" + failures);
console.log("OBJECT_LITERAL_QUOTED_KEYS_DONE");
