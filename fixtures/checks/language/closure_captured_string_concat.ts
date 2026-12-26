// Concatenar string com variavel CAPTURADA por closure emitia a string literal
// "undefined" em vez do valor. A leitura da capturada nao e um Identifier: vira
// acesso a campo do ambiente do closure, e a dica de forma desse ambiente guarda
// o valor INICIAL da caixa (undefined). O emissor confiava nessa inferencia e
// trocava a expressao por uma constante em tempo de compilacao — silencioso, e
// atinge qualquer rotulo montado por concatenacao (`"R$ " + total`). A mesma
// variavel em aritmetica dava o valor certo, o que escondia o defeito.
import "native:string";
import { console } from "native:console";

let failures = 0;
function check(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    failures += 1;
    console.log("FAIL " + label + ": esperado '" + expected + "' recebido '" + actual + "'");
  }
}

function ternaryConst(a: number): string {
  const value = a > 0 ? 42 : 24;
  const readInClosure = (): number => value;
  return "v=" + value + "|closure=" + readInClosure();
}

function literalConst(a: number): string {
  const value = 7;
  const readInClosure = (): number => value + a;
  return "v=" + value + "|closure=" + readInClosure();
}

function mutableLet(a: number): string {
  let value = a > 0 ? 5 : 6;
  const readInClosure = (): number => value;
  const before = "v=" + value;
  value = 9;
  return before + "|depois=" + value + "|closure=" + readInClosure();
}

function stringCapture(a: number): string {
  const label = a > 0 ? "sim" : "nao";
  const readInClosure = (): string => label;
  return "s=" + label + "|closure=" + readInClosure();
}

function functionExpression(a: number): string {
  const value = a > 0 ? 14 : 24;
  const readInClosure = function (): number { return value; };
  return "v=" + value + "|closure=" + readInClosure();
}

check("ternaryConst", ternaryConst(1), "v=42|closure=42");
check("literalConst", literalConst(1), "v=7|closure=8");
check("mutableLet", mutableLet(1), "v=5|depois=9|closure=9");
check("stringCapture", stringCapture(1), "s=sim|closure=sim");
check("functionExpression", functionExpression(1), "v=14|closure=14");

console.log("failures=" + failures);
console.log("CLOSURE_CAPTURED_STRING_CONCAT_DONE");
