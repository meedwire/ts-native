import "native:string";
import { console } from "native:console";
import { framework, library, linkFlag } from "native:link";

// Declaracao de requisito de link: nao gera codigo, nao tem efeito em runtime.
// O programa tem que rodar normalmente com ela no meio.
framework("Foundation");
library("objc");
linkFlag("-Wl,-dead_strip");
// Duplicata e descartada preservando a primeira ocorrencia.
framework("Foundation");

console.log("NATIVE_LINK_DECLARATION_START");

function soma(a: number, b: number): number {
  return a + b;
}

if (soma(2, 3) !== 5) throw new Error("aritmetica quebrada pela declaracao");

console.log("NATIVE_LINK_DECLARATION_DONE");
