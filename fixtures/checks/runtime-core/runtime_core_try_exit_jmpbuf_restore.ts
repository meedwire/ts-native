import { console } from "native:console";

// Regressao: `return`/`break`/`continue` que saem de um bloco try devem restaurar
// _ntsc_current_jmp_buf (o caminho normal de saida do try fazia isso, mas o salto
// direto pro epilogo/fim-do-loop pulava o restore). Sem o restore, o global fica
// apontando pro jmp_buf ESTATICO do try de um frame ja morto, e qualquer throw
// posterior faz longjmp pra dentro de stack reciclado — o SIGSEGV data-dependent
// em .L_arr_push_*_fast do repro-exe-toplevel-sigsegv (catch morto lendo slots de
// frame reaproveitados e fazendo push num Value qualquer).
function returnsFromTry(): number {
  try {
    return 1;
  } catch {
    return 2;
  }
}

function breaksFromTry(): number {
  let i = 0;
  while (i < 5) {
    try {
      i += 1;
      break;
    } catch {
      return -1;
    }
  }
  return i;
}

function continuesFromTry(): number {
  let i = 0;
  let sum = 0;
  while (i < 3) {
    i += 1;
    try {
      if (i === 2) continue;
      sum += i;
    } catch {
      return -1;
    }
  }
  return sum;
}

console.log("TRY_EXIT_RETURN", returnsFromTry());
console.log("TRY_EXIT_BREAK", breaksFromTry());
console.log("TRY_EXIT_CONTINUE", continuesFromTry());

// Throw depois dos escapes: precisa aterrissar no handler ATUAL correto...
let caught = 0;
try {
  throw new Error("boom");
} catch {
  caught = 1;
}
console.log("TRY_EXIT_CAUGHT", caught);

// ...e um throw sem handler ativo precisa cair no diagnostico de uncaught e
// haltar limpo (exit 1) — nunca longjmpar pro jmp_buf vazado de um frame morto.
console.log("TRY_EXIT_BEFORE_UNCAUGHT");
throw new Error("expected-uncaught");
