import "native:string";
import { console } from "native:console";

// Regressao: o tamanho que o LITERAL guarda e o que `charCodeAt`, `slice` e `indexOf` usam sao a mesma conta, em
// unidades UTF-16. Quando o literal contava caracteres e a leitura andava por bytes, o fim do texto com acento ficava
// fora do alcance, e todo varredor `while (i < s.length) s.charCodeAt(i)` perdia a cauda EM SILENCIO: uma folha de
// estilo com acento nos comentarios perdia as ultimas regras.
let failures = 0;

function expectNum(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

const two = "áb";
expectNum("length", two.length, 2);
expectNum("unidade-0", two.charCodeAt(0), 225);
// A ultima unidade: era ela que ficava fora do alcance.
expectNum("unidade-1-alcancavel", two.charCodeAt(1), 98);
expectNum("indexOf-em-unidades", two.indexOf("b"), 1);
expectNum("bytes", two.byteLength, 3);
expectNum("byte-2-alcancavel", two.byteAt(2), 98);

// O padrao que quebrava de verdade: varrer ate o fim e achar o delimitador.
// Um parser (CSS, JSON, tokenizador) depende exatamente disto.
const scan = "/* comentário */ fim}";
let found = -1;
let i = 0;
while (i < scan.length) {
  if (scan.charCodeAt(i) === 125) {
    found = i;
    i = scan.length;
  } else {
    i = i + 1;
  }
}
expectNum("delimitador-final-encontrado", found >= 0 ? 1 : 0, 1);

// Literal 100% ASCII continua igual: os dois dominios coincidem.
const ascii = "abc";
expectNum("ascii-length", ascii.length, 3);
expectNum("ascii-ultimo", ascii.charCodeAt(2), 99);

console.log("failures=" + failures);
console.log("STRING_LITERAL_NON_ASCII_LENGTH_DOMAIN_DONE");
