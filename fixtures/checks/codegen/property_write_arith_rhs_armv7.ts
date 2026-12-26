import { console } from "native:console";

// Reproducao minima do miscompile armv7 encontrado no M8:
// um WRITE de propriedade cuja RHS combina LEITURAS de propriedade (inclusive da
// propria propriedade/objeto alvo) com aritmetica grava LIXO no emitter armv7.
// No arm64/x86_64 o resultado e correto. Contorno canonico: computar num LOCAL
// antes do write (casos "-local" abaixo provam o contorno no mesmo binario).
//
// Descoberto no P2: `entry.cmdCount = packed.count - entry.cmdStart` gravava
// NaN/lixo (read-back fora de faixa) com operandos sanos (4 e 3); a mesma
// subtracao via local gravava 1 corretamente. O padrao composto `e.f += d`
// tem a mesma forma apos o lowering e tambem esta coberto aqui.

interface Src {
  count: number;
}

interface Dst {
  start: number;
  total: number;
  shifted: number;
}

function makeSrc(count: number): Src {
  return { count };
}

function makeDst(start: number): Dst {
  return { start, total: 0, shifted: 0 };
}

let failures = 0;
function check(label: string, got: number, want: number): void {
  if (got !== want) {
    failures += 1;
    console.log("divergente " + label + ": got=" + got + " want=" + want);
  }
}

const src = makeSrc(4);
const dst = makeDst(3);

// 1. Write com RHS = leitura de outra propriedade - leitura do proprio objeto.
dst.total = src.count - dst.start;
check("sub-inline", dst.total, 1);

// 2. O contorno com local (deve passar em toda arquitetura).
const localTotal = src.count - dst.start;
dst.total = localTotal;
check("sub-local", dst.total, 1);

// 3. Compound assignment sobre campo (lowering = leitura+escrita da mesma prop).
dst.shifted = 10;
dst.shifted += src.count;
check("compound-inline", dst.shifted, 14);

// 4. Self-add inline.
dst.shifted = 5;
dst.shifted = dst.shifted + dst.start;
check("selfadd-inline", dst.shifted, 8);

if (failures === 0) {
  console.log("PROPERTY_WRITE_ARITH_RHS OK");
} else {
  console.log("PROPERTY_WRITE_ARITH_RHS FALHOU " + failures);
}
