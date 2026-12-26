import "native:string";
import { console } from "native:console";

// `finally` so rodava quando havia EXCECAO. Sair do try por `return` — o caminho
// mais comum — pulava direto para o epilogo, entao toda limpeza escrita em
// finally vazava em silencio. Nao dava erro: simplesmente nao acontecia.
//
// Cobre tambem o valor de retorno: ele e avaliado ANTES do finally e precisa
// sobreviver a ele. Guardar em registrador nao serve — o emissor de statements
// reseta o estado de registradores, e com uma chamada dentro do finally o valor
// voltava trocado.
let failures = 0;
let log = "";

function expectStr(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

function retornoAntecipado(): string {
  log = log + "[abre]";
  try {
    return "cedo";
  } finally {
    log = log + "[fecha]";
  }
}

function retornoNormal(): string {
  log = log + "[abre]";
  try {
    const valor = "fim";
    return valor;
  } finally {
    log = log + "[fecha]";
  }
}

// O finally faz CHAMADAS: o valor de retorno tem que sobreviver a elas.
function finallyComChamada(): string {
  try {
    return "preservado";
  } finally {
    log = log + ("" + log.length);
  }
}

function comExcecao(): string {
  log = log + "[abre]";
  try {
    throw new Error("boom");
  } catch {
    return "pegou";
  } finally {
    log = log + "[fecha]";
  }
}

function aninhado(): string {
  log = log + "[a1]";
  try {
    log = log + "[a2]";
    try {
      return "interno";
    } finally {
      log = log + "[f2]";
    }
  } finally {
    log = log + "[f1]";
  }
}

log = "";
expectStr("retorno-antecipado", retornoAntecipado(), "cedo");
expectStr("log-antecipado", log, "[abre][fecha]");

log = "";
expectStr("retorno-normal", retornoNormal(), "fim");
expectStr("log-normal", log, "[abre][fecha]");

log = "";
expectStr("valor-sobrevive-chamada", finallyComChamada(), "preservado");

log = "";
expectStr("com-excecao", comExcecao(), "pegou");
expectStr("log-excecao", log, "[abre][fecha]");

// Sair de dois try por um return so: os DOIS finally rodam, de dentro para fora.
log = "";
expectStr("aninhado", aninhado(), "interno");
expectStr("log-aninhado", log, "[a1][a2][f2][f1]");

console.log("failures=" + failures);
console.log("TRY_FINALLY_ON_RETURN_DONE");
