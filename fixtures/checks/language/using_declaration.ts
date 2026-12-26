import "native:string";
import { console } from "native:console";

// `using r = ...` libera o recurso ao SAIR do bloco, por qualquer via, chamando `r[Symbol.dispose]()`.
// Até 2026-12-26 não compilava (KNOWN_ISSUES 472). Os outros casos estão em `using.ts`.
let failures = 0;
let log = "";

function expectStr(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

class Recurso {
  readonly nome: string;
  constructor(nome: string) {
    this.nome = nome;
  }
  [Symbol.dispose](): void {
    log = log + "[" + this.nome + "]";
  }
}

function saidaNormal(): string {
  using r = new Recurso("a");
  log = log + "[usa]";
  return "fim";
}

function saidaAntecipada(cedo: boolean): string {
  using r = new Recurso("b");
  if (cedo) return "cedo";
  return "tarde";
}

// Ordem INVERSA de liberacao, como a especificacao manda.
function doisRecursos(): string {
  using primeiro = new Recurso("1");
  using segundo = new Recurso("2");
  return "dois";
}

// O método usa `this`: a chamada precisa levar o receptor.
function comCampo(): string {
  using r = new Recurso("campo");
  return "ok";
}

log = "";
expectStr("saida-normal", saidaNormal(), "fim");
expectStr("log-normal", log, "[usa][a]");

log = "";
expectStr("saida-antecipada", saidaAntecipada(true), "cedo");
expectStr("log-antecipada", log, "[b]");

log = "";
expectStr("dois-recursos", doisRecursos(), "dois");
expectStr("log-ordem-inversa", log, "[2][1]");

log = "";
expectStr("com-campo", comCampo(), "ok");
expectStr("log-com-campo", log, "[campo]");

console.log("failures=" + failures);
console.log("USING_DECLARATION_DONE");
