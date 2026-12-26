import "native:string";
import { console } from "native:console";
import { defaultParamArmLike } from "./function_default_parameters_lib";

// Parametro com valor padrao. O compilador aceitava `= valor` e DESCARTAVA o
// padrao: o argumento omitido chegava `undefined`. Foi o que quebrou o reuso do
// rebuild memoizado (M8): `__ntui_web_arm_rebuild_reuse(..., inset: number = 0)`
// era chamado sem `inset`, `sidecar.inset !== undefined` recusava com motivo 4, e
// todo abrir/fechar de painel refazia a cena inteira.

let falhas = 0;
function confere(nome: string, obtido: string, esperado: string): void {
  if (obtido !== esperado) {
    falhas += 1;
    console.log("FALHA " + nome + ": obtido=" + obtido + " esperado=" + esperado);
  }
}

function topo(a: number, b: number = 10): number { return a + b; }
function textoPadrao(nome: string = "mundo"): string { return "ola " + nome; }
function usaAnterior(a: number, b: number = a + 1): number { return a * b; }
const seta = (x: number, fator: number = 3): number => x * fator;
function fabrica(inicial: number = 7): () => number {
  return () => inicial;
}
class Contador {
  total: number = 0;
  soma(passo: number = 5): number {
    this.total = this.total + passo;
    return this.total;
  }
}

confere("topo omitido", "" + topo(1), "11");
confere("topo explicito", "" + topo(1, 2), "3");
confere("topo undefined explicito", "" + topo(1, undefined), "11");
confere("string omitida", textoPadrao(), "ola mundo");
confere("usa parametro anterior", "" + usaAnterior(4), "20");
confere("arrow omitido", "" + seta(2), "6");
confere("capturado por closure", "" + fabrica()(), "7");
confere("capturado explicito", "" + fabrica(9)(), "9");
const contador = new Contador();
contador.soma();
confere("metodo omitido", "" + contador.soma(), "10");
confere("exportado de outro modulo", defaultParamArmLike(360, 640), "ok:1000");

// Chamada de closure/metodo nao conhece a aridade do alvo: o argumento omitido
// tem que chegar `undefined`, nao o lixo que sobrou no registrador.
const semPadrao = (x: number, y?: number): number => (y === undefined ? 1 : 0) + x * 0;
class SemPadrao { m(p?: number): number { return p === undefined ? 1 : 0; } }
confere("closure sem padrao recebe undefined", "" + semPadrao(4), "1");
confere("metodo sem padrao recebe undefined", "" + new SemPadrao().m(), "1");

console.log("DEFAULT_PARAMS falhas=" + falhas);
if (falhas !== 0) throw new Error("parametros padrao nao aplicados");
console.log("FUNCTION_DEFAULT_PARAMETERS_DONE");
