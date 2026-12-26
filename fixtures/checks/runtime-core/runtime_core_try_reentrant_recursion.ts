import { console } from "native:console";

// Regressao: o registro de ativacao do try (jmp_buf + old + setjmp-ret) era BSS
// ESTATICO por try-site. Recursao re-entrando o MESMO try (render de filhos do
// ts-native-ui) clobberava o old salvo e o contexto do setjmp do pai: um throw
// em profundidade fazia o rethrow longjmpar para si mesmo (loop infinito de
// longjmp -> catch -> finally -> rethrow, 100% CPU — o freeze do POS) ou para
// um frame morto (SIGSEGV data-dependent). Com o registro no FRAME, cada
// ativacao tem seu proprio jmp_buf e o unwind atravessa so frames VIVOS.

let okFinallys = 0;
function deepOk(depth: number): number {
  try {
    if (depth === 3) return 7;
    return deepOk(depth + 1) + 1;
  } finally {
    okFinallys += 1;
  }
}

let unwindFinallys = 0;
function deepThrow(depth: number): number {
  try {
    if (depth === 3) throw new Error("deep-boom");
    return deepThrow(depth + 1) + 1;
  } finally {
    unwindFinallys += 1;
  }
}

console.log("TRY_REENTRANT_OK", deepOk(0));
console.log("TRY_REENTRANT_OK_FINALLYS", okFinallys);

let caught = "no";
try {
  deepThrow(0);
} catch {
  caught = "yes";
}
console.log("TRY_REENTRANT_CAUGHT", caught);
console.log("TRY_REENTRANT_UNWIND_FINALLYS", unwindFinallys);

// E um throw sem handler depois de toda a recursao tem que cair no diagnostico
// de uncaught e haltar limpo (exit 1) — nunca ciclar num jmp_buf clobberado.
console.log("TRY_REENTRANT_BEFORE_UNCAUGHT");
throw new Error("expected-uncaught");
