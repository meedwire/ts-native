import { console } from "native:console";

// `function f() {}` DENTRO de outra funcao nao existia: o lowering devolvia um
// statement de funcao de modulo no meio do corpo, o emitter so sabe trata-lo no
// topo, e o nome ficava sem resolver ("Unresolved identifier: f"). Quem quisesse
// uma auxiliar local tinha que escrever `const f = () => {}`.
//
// Isto cobre as tres formas que precisam valer: declarar e usar, usar ANTES de
// declarar (hoisting do JavaScript), e uma aninhada dentro da outra.
let failures = 0;

function expectStr(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

function declaraDepoisUsa(n: number): string {
  function dobro(v: number): number {
    return v * 2;
  }
  return "d=" + dobro(n);
}

function usaAntesDeDeclarar(n: number): string {
  const resultado = triplo(n);
  function triplo(v: number): number {
    return v * 3;
  }
  return "t=" + resultado;
}

function aninhadaEmAninhada(n: number): string {
  function externa(v: number): number {
    function interna(w: number): number {
      return w + 1;
    }
    return interna(v) * 10;
  }
  return "a=" + externa(n);
}

// Auxiliar local que fecha sobre o parametro da funcao que a contem.
function capturaParametro(base: number): string {
  function somaBase(v: number): number {
    return base + v;
  }
  return "c=" + somaBase(5);
}

// O caso que o app POS quebrou: uma CLOSURE (arrow) que chama a auxiliar
// declarada na mesma funcao. Exige que o nome da aninhada seja tratado como
// binding local pela analise de escopo — e que o proprio no do nome NAO seja
// visitado de dentro dela, senao a funcao aparece capturando a si mesma e o slot
// de env nasce vazio ("attempted to call non-function").
function closureChamaAninhada(n: number): string {
  function dobrar(v: number): number {
    return v * 2;
  }
  const aplicar = (v: number): number => dobrar(v);
  return "f=" + aplicar(n);
}

expectStr("closure-chama-aninhada", closureChamaAninhada(4), "f=8");
expectStr("declara-depois-usa", declaraDepoisUsa(4), "d=8");
expectStr("hoisting", usaAntesDeDeclarar(4), "t=12");
expectStr("aninhada-em-aninhada", aninhadaEmAninhada(4), "a=50");
expectStr("captura-parametro", capturaParametro(10), "c=15");

console.log("failures=" + failures);
console.log("NESTED_FUNCTION_DECLARATION_DONE");
