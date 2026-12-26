// Teste de verdade de number: -0, +0 e NaN sao falsos; fracoes (inclusive negativas) e Infinity, verdadeiros.
// `-0` e um objeto `HeapKind.Number` (nao cabe no inteiro imediato), entao o teste de verdade tem que olhar o double.
// Cobre if, &&, ||, !, ?:, Boolean() e while. Saida identica a do Node.
import { console } from "native:console";
import "native:string";

function viaIf(value: number): string {
  if (value) return "T";
  return "F";
}

function viaTernary(value: number): string {
  return value ? "T" : "F";
}

function viaNot(value: number): string {
  return !value ? "F" : "T";
}

function viaBoolean(value: number): string {
  return Boolean(value) ? "T" : "F";
}

function viaAnd(value: number): string {
  return String(value && 7);
}

function viaOr(value: number): string {
  return String(value || 9);
}

function viaWhile(value: number): string {
  let n = 0;
  while (value) {
    n++;
    value = 0;
  }
  return String(n);
}

function all(value: number): string {
  return viaIf(value) + viaTernary(value) + viaNot(value) + viaBoolean(value) + " " + viaAnd(value) + " " + viaOr(value) + " " + viaWhile(value);
}

const negZero = -0;
const zero = 0;
const nan = 0 / 0;
const computedNegZero = zero * -1;
const half = 0.5;
const negHalf = -0.5;

console.log(all(negZero));
console.log(all(zero));
console.log(all(nan));
console.log(all(computedNegZero));
console.log(all(half));
console.log(all(negHalf));
console.log(all(1 / 0));
console.log(all(-1 / 0));
console.log(all(5));

// Literais direto na condicao (caminho estatico) e valor vindo de conta.
let literal = "";
if (-0) literal += "T"; else literal += "F";
literal += -0 ? "T" : "F";
literal += !-0 ? "n" : "y";
literal += Boolean(-0) ? "T" : "F";
literal += (-0 && 1) === 0 ? "z" : "?";
literal += (-0 || 4) === 4 ? "o" : "?";
if (0.0) literal += "T"; else literal += "F";
if (0.1 + 0.2) literal += "T"; else literal += "F";
console.log(literal);
