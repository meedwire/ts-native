import { console } from "native:console";
import "native:string";
import { performance } from "native:performance";

// Regressao da familia temp-pool: `performance.measure(nm("m"), nm("a"), nm("b"))`
// avaliava cada operando num temporario e o seguinte chamava funcao TS, que nao
// preserva o pool: nome e marcas saiam trocados/perdidos. Os operandos agora
// esperam na pilha (emitOperandsAcrossCalls). Auto-verificada: o `native:performance` nao tem equivalente no loader do Node;
// os valores esperados sao os da spec (User Timing). So entram casos em que o
// mesmo programa com literais ja acerta (mark/getEntriesByType/clearMarks tem
// subconjunto proprio, fora do escopo).
function nm(x: string): string { return x; }
function nm3(x: string): string { return nm(nm(nm(x))); }

let failures = 0;
function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

performance.mark("a");
performance.mark("b");
performance.measure(nm("m1"), nm("a"), nm("b"));
expectEq("m1", performance.getEntriesByName("m1").length, 1);
performance.measure(nm3("m2"), nm3("a"), nm3("b"));
expectEq("m2", performance.getEntriesByName("m2").length, 1);
performance.measure("m3", nm("a"), "b");
expectEq("m3", performance.getEntriesByName("m3").length, 1);
performance.measure("m4", "a", nm("b"));
expectEq("m4", performance.getEntriesByName("m4").length, 1);
performance.measure(nm("m5"), "a", "b");
expectEq("m5 by name+type", performance.getEntriesByName(nm("m5"), nm("measure")).length, 1);
expectEq("m5 deep by name+type", performance.getEntriesByName(nm3("m5"), nm3("measure")).length, 1);
console.log("failures=" + failures);
console.log("PERFORMANCE_OPERANDS_ACROSS_CALLS_DONE");
