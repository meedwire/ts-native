/**
 * save-elim com `try` (setjmp/longjmp): o segundo retorno de setjmp cai no mesmo ponto do CFG. Valores definidos antes
 * do `try` e lidos no catch/finally/depois tem que continuar corretos; funcao com `bl setjmp` nao pode perder save vivo.
 */
import "native:string";
import { console } from "native:console";

function spin(n: number): number {
  let acc = 3;
  let i = 0;
  while (i < n) {
    acc = (acc * 17 + i) % 65521;
    i += 1;
  }
  return acc;
}
function maybeThrow(i: number): number {
  if (i % 3 === 0) throw new Error("boom" + i);
  return spin(i % 5) + i;
}

function tryCatch(n: number): string {
  const before = spin(n) + n;
  const label = "L" + n;
  let out = "";
  for (let i = 0; i < 6; i++) {
    try {
      const v = maybeThrow(i + n);
      out += label + ":" + v + ";";
    } catch (error) {
      out += (error instanceof Error ? error.message : "?") + "/" + before + ";";
    }
  }
  return out + before;
}
function tryFinally(n: number): number {
  let order = n;
  const keep = spin(n);
  try {
    try {
      order += maybeThrow(n);
    } finally {
      order = order * 2 + keep;
    }
  } catch (error) {
    order += error instanceof Error ? error.message.length : 0;
  }
  return order + keep;
}
function rethrow(n: number): string {
  const a = spin(n);
  try {
    try {
      maybeThrow(n * 3);
    } catch (error) {
      throw new Error("re:" + (error instanceof Error ? error.message : "?") + a);
    }
  } catch (error) {
    return error instanceof Error ? error.message : "?";
  }
  return "none" + a;
}
function returnInTry(n: number): number {
  const base = spin(n);
  try {
    if (n % 2 === 0) return base + maybeThrow(n + 1);
    return base - 1;
  } finally {
    spin(2);
  }
}

let acc = "";
for (let i = 1; i < 6; i++) {
  acc += tryCatch(i) + "|";
  acc += tryFinally(i) + "|";
  acc += rethrow(i) + "|";
  try {
    acc += returnInTry(i) + "|";
  } catch (error) {
    acc += "T" + (error instanceof Error ? error.message : "?") + "|";
  }
}
console.log(acc);
console.log("CODEGEN_SAVE_ELIM_TRY_SETJMP_DONE");
