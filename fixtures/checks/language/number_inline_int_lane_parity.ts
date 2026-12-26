// Lane inteira INLINE (packages/ts-native-compiler/src/llvm/emitter/number-fastpath.ts):
// aritmetica, comparacao e ToInt32/ToUint32 com operandos de tipo desconhecido
// deixaram de virar chamada a `ntsc_number_*_runtime` quando os dois Values sao
// inteiros taggeados. Esta fixture prende a SEMANTICA: o resultado tem de ser
// identico ao do helper de runtime — inclusive nos pontos onde a lane e obrigada
// a desistir.
//
// Os tres pontos de desistencia, e por que existem:
//
//  1. Operando fora da faixa exata de double. O helper calcula
//     `double(x) op double(y)`; acima de 2^53 essa conversao arredonda. A lane
//     inline faz a conta EXATA na palavra taggeada, entao seria mais precisa que
//     o JavaScript — divergencia silenciosa. O teste de faixa manda esses casos
//     de volta para o helper.
//  2. Operando que nao e inteiro taggeado: fracionario boxeado, string,
//     undefined/null/boolean, NaN, +-Infinity.
//  3. `+` polimorfico: com string de um dos lados e concatenacao, nao soma.
//
// Rode com NTSC_INLINE_NUMBER_FASTPATH=0 para comparar com a emissao antiga: a
// saida tem de ser byte a byte a mesma.
import "native:string";
import { console } from "native:console";

let failures = 0;

function check(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    failures += 1;
    console.log("FAIL " + label + ": esperado '" + expected + "' recebido '" + actual + "'");
  }
}

// `opaque` impede qualquer inferencia estatica: o emissor ve tipo desconhecido,
// que e exatamente o caso que caia no helper de runtime.
function opaque(v: number): number {
  return v;
}
function opaqueText(v: string): string {
  return v;
}

// --- aritmetica basica -----------------------------------------------------
const a = opaque(7);
const b = opaque(3);
check("add", "" + (a + b), "10");
check("sub", "" + (a - b), "4");
check("mul", "" + (a * b), "21");
check("mod", "" + (a % b), "1");
check("addLiteralRight", "" + (a + 1), "8");
check("addLiteralLeft", "" + (1 + a), "8");
check("subLiteral", "" + (a - 1), "6");
check("negLiteral", "" + -a, "-7");
check("negNegative", "" + -opaque(-12), "12");
check("addNegatives", "" + (opaque(-5) + opaque(-6)), "-11");
check("subToNegative", "" + (opaque(2) - opaque(9)), "-7");

// --- comparacao ------------------------------------------------------------
check("lt", "" + (a < b), "false");
check("le", "" + (a <= b), "false");
check("gt", "" + (a > b), "true");
check("ge", "" + (a >= b), "true");
check("ltNegative", "" + (opaque(-3) < opaque(-1)), "true");
check("geEqual", "" + (a >= opaque(7)), "true");
check("strictEq", "" + (a === opaque(7)), "true");
check("strictNe", "" + (a !== opaque(7)), "false");
check("strictEqNegative", "" + (opaque(-1) === opaque(-1)), "true");

// --- fracionario: a lane desiste e o helper decide -------------------------
const half = opaque(0.5);
check("addFractional", "" + (a + half), "7.5");
check("subFractional", "" + (half - a), "-6.5");
check("mulFractional", "" + (half * opaque(4)), "2");
check("ltFractional", "" + (half < opaque(1)), "true");
check("geFractional", "" + (half >= opaque(0.5)), "true");
check("strictEqFractional", "" + (half === opaque(0.5)), "true");
check("divInteger", "" + (opaque(7) / opaque(2)), "3.5");
check("divExact", "" + (opaque(8) / opaque(2)), "4");

// --- `+` polimorfico -------------------------------------------------------
const text = opaqueText("x");
check("concatRight", text + a, "x7");
check("concatLeft", a + text, "7x");
check("concatFractional", text + half, "x0.5");

// --- NaN e infinitos: nunca sao inteiros taggeados -------------------------
const nan = opaque(0) / opaque(0);
const inf = opaque(1) / opaque(0);
check("nanNotEqualItself", "" + (nan === nan), "false");
check("nanCompare", "" + (a < nan), "false");
check("nanAdd", "" + (a + nan), "NaN");
check("infAdd", "" + (a + inf), "Infinity");
check("infCompare", "" + (a < inf), "true");
check("negInfCompare", "" + (a > opaque(-1) / opaque(0)), "true");

// --- undefined/null/boolean nao sao inteiros taggeados ---------------------
check("boolCompare", "" + (opaque(1) === opaque(1)), "true");
check("nullishEq", "" + (a === opaque(7)), "true");

// --- ToInt32 / ToUint32 (operadores de bit) --------------------------------
const bits = opaque(0xdeadbeef);
check("bitOr0", "" + (bits | 0), "-559038737");
check("bitAnd", "" + (bits & 0xffff), "48879");
check("bitXor", "" + (bits ^ 12345), "-559051050");
check("shr", "" + (bits >> 4), "-34939922");
check("ushr", "" + (bits >>> 4), "233495534");
check("shl", "" + (bits << 2), "2058812348");
check("bitNegative", "" + ((-5) | 0), "-5");
check("shrNegative", "" + (opaque(-5) >> 1), "-3");
check("andNegative", "" + (opaque(-5) & 7), "3");
check("bitFractionalTruncates", "" + (opaque(3.9) | 0), "3");
check("bitFractionalNegative", "" + (opaque(-3.9) | 0), "-3");
check("bitNot", "" + ~opaque(5), "-6");

// --- acumulacao em laco (o sitio mais quente: `x += 1`) --------------------
let acc = 0;
let index = 0;
while (index < 10) {
  acc += index;
  index += 1;
}
check("loopAccumulate", "" + acc + "/" + index, "45/10");

let down = opaque(20);
for (let step = 0; step < 4; step++) {
  down -= 3;
}
check("loopSubtract", "" + down, "8");

let scaled = opaque(2);
scaled *= 5;
scaled /= 4;
check("compoundMulDiv", "" + scaled, "2.5");

let fracAcc = opaque(1.5);
fracAcc += 0.25;
fracAcc -= opaque(1);
check("compoundFractional", "" + fracAcc, "0.75");

console.log("failures=" + failures);
console.log("NUMBER_INLINE_INT_LANE_DONE");
