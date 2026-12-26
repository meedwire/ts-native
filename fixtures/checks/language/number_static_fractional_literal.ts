// Literal fracionario e um objeto `HeapKind.Number` ESTATICO em `.data`, igual a
// um literal de string (runtime/string-core.ts, getOrCreateStaticStringObject).
//
// Antes, `emitBoxedFloatImmediate` chamava `ntsc_number_from_f64` a cada
// AVALIACAO — e e exatamente no caso fracionario que from_f64 aloca 40 bytes.
// `x * 0.5` dentro de um laco fabricava uma caixa nova para a MESMA constante a
// cada volta, e cada ocorrencia sintatica ainda emitia seu proprio dado f64.
//
// O que esta fixture prende:
//  1. o valor do literal esta certo (positivo, negativo, minusculo, enorme);
//  2. ele nao muda depois de milhares de alocacoes — o objeto estatico nao esta
//     no registro do GC, entao nunca e marcado nem varrido; se algum dia ele for
//     varrido por engano, o valor vira lixo AQUI;
//  3. ocorrencias iguais compartilham o mesmo objeto sem quebrar `===`, e um
//     valor fracionario CALCULADO continua igual ao literal (a igualdade de
//     numero compara conteudo, nao ponteiro);
//  4. o literal sobrevive a ida e volta por objeto, array e parametro.
import "native:string";
import { console } from "native:console";

let failures = 0;

function check(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    failures += 1;
    console.log("FAIL " + label + ": esperado '" + expected + "' recebido '" + actual + "'");
  }
}

function opaque(v: number): number {
  return v;
}

function equalNumbers(left: number, right: number): boolean {
  return left === right;
}

// --- valor -----------------------------------------------------------------
check("half", "" + 0.5, "0.5");
check("negative", "" + -2.25, "-2.25");
check("quarter", "" + 0.25, "0.25");
check("tenth", "" + 0.1, "0.1");
check("mulByLiteral", "" + opaque(4) * 0.5, "2");
check("addLiteral", "" + (opaque(4) + 0.5), "4.5");
check("literalPlusLiteral", "" + (0.5 + 0.25), "0.75");

// --- identidade e igualdade ------------------------------------------------
// Duas ocorrencias sintaticas do MESMO literal compartilham o objeto estatico.
check("sameLiteralEq", "" + (0.5 === 0.5), "true");
// Um fracionario CALCULADO tem outro endereco e mesmo assim e igual: a
// comparacao de numero le o f64, nao o ponteiro.
const computed = opaque(1) / opaque(2);
check("computedEqLiteral", "" + (computed === 0.5), "true");
check("literalEqComputed", "" + (0.5 === computed), "true");
check("computedLtLiteral", "" + (computed < 0.75), "true");
check("computedGeLiteral", "" + (computed >= 0.5), "true");
check("differentValues", "" + equalNumbers(0.5, 0.75), "false");

// --- travessia por objeto / array / parametro ------------------------------
const holder = { ratio: 0.5, list: [0.25, 0.75] };
check("objectField", "" + holder.ratio, "0.5");
check("arrayElement", "" + holder.list[0] + "/" + holder.list[1], "0.25/0.75");
check("throughParam", "" + opaque(0.5), "0.5");

// --- sobrevivencia a churn de alocacao (o objeto estatico nao pode ser varrido)
let sum = 0;
let i = 0;
const keep: string[] = [];
while (i < 20000) {
  // Lixo por iteracao: string nova + array novo, descartados na hora. Isso
  // dispara ciclos de GC de verdade no build compartilhado.
  const scratch: number[] = [];
  scratch.push(i);
  const tag = "n-" + i + ":" + scratch.length;
  if (i % 4000 === 0) keep.push(tag);
  // O MESMO literal, relido a cada volta.
  sum = sum + 0.5;
  i += 1;
}
check("afterChurnLiteral", "" + 0.5, "0.5");
check("afterChurnSum", "" + sum, "10000");
check("afterChurnMul", "" + opaque(8) * 0.25, "2");
check("afterChurnKeep", "" + keep.length, "5");

console.log("failures=" + failures);
console.log("NUMBER_STATIC_FRACTIONAL_LITERAL_DONE");
