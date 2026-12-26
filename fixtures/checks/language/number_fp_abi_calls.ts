import { console } from "native:console";

// Convencao FP interna (f64-abi.ts): funcoes privadas cujas referencias sao todas chamadas diretas passam
// `number` em d{k}/xmm{k} e devolvem em d0/xmm0. O que importa aqui e o resultado ser o do Node em todos os
// casos de borda, e as funcoes que NAO podem usar a convencao (valor de primeira classe, `.call`, parametro
// padrao, `try`) continuarem corretas ao lado das que usam.

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

// Elegiveis: parametro e retorno FP, todos os usos na lane.
function half(x: number): number { return x * 0.5; }
function mix(a: number, b: number, c: number): number { return a * 0.25 + b * c; }
function twice(x: number): number { return half(x) * 4; }
function neg(x: number): number { return -x * 0.5; }
function root(x: number, y: number): number { return Math.sqrt(x * x + y * y); }
function floorHalf(x: number): number { return Math.floor(x * 0.5); }
function ratio(a: number, b: number): number { return a / b; }
function bigger(a: number, b: number): boolean { return a * 0.5 > b * 0.5; }
function clampLow(x: number): number { return x > 0.5 ? x : 0.5; }
function fall(x: number): number { return x < 0 ? -x * 0.5 : x * 0.25; }
function sixParams(a: number, b: number, c: number, d: number, e: number, f: number): number {
  return a + b * 2 + c * 3 - d / 2 + e * 0.5 - f * 0.25;
}

// Mistura de parametros FP e Value: o string/booleano continua em registrador inteiro.
function tagged(label: string, x: number, flag: boolean, y: number): string {
  return label + ":" + show(x * 0.5 + y) + (flag ? "!" : "?");
}
function eightParams(a: number, s: string, b: number, c: number, t: string, d: number, e: number, f: number): string {
  return s + t + show(a * 0.5 + b * 0.25 + c + d + e + f);
}

// Recursao fracionaria e mutua.
function fact(n: number): number { return n <= 1 ? 1 : n * fact(n - 1); }
function evenSum(n: number): number { return n <= 0 ? 0 : n * 0.5 + oddSum(n - 1); }
function oddSum(n: number): number { return n <= 0 ? 0 : n * 0.25 + evenSum(n - 1); }
function halves(n: number): number { return n < 0.001 ? n : halves(n * 0.5) + n * 0.5; }

// Excecao no callee, capturada fora (longjmp): nada fica vivo em registrador FP.
function boom(x: number): number {
  if (x > 3) throw new Error("big");
  return x * 0.5;
}
function guarded(x: number): string {
  try {
    return show(boom(x) * 2);
  } catch (e) {
    return "caught";
  }
}

// `try` dentro do callee: fica na convencao de Value (retorno sob finally).
let cleanup = 0;
function withFinally(x: number): number {
  try {
    return x * 0.5;
  } finally {
    cleanup = cleanup + 1;
  }
}

// Parametro padrao: inelegivel (compara com undefined e escreve o parametro).
function withDefault(x: number, y: number = 0.5): number { return x * y; }

// Usada como valor: inelegivel; ao lado de uma funcao identica que usa a convencao.
function viaCallback(x: number): number { return x * 0.75; }
function viaDirect(x: number): number { return x * 0.75; }
function applyTwice(fn: (v: number) => number, v: number): number { return fn(fn(v)); }
const alias = viaCallback;

// `.call`: inelegivel.
function viaCall(x: number): number { return x * 1.5; }

// Parametro lido varias vezes (todas na lane) e acumulador na pilha (chamada como operando esquerdo).
function thrice(x: number): number { return x * x * x * 0.5 + x * 0.5 - x; }
function left(x: number, y: number): number { return half(x) + half(y) * half(x + y); }

const specials: number[] = [0, -0, 1, -1, 0.5, -0.5, 1 / 3, 1e300, -1e300, 5e-324, 2147483647, 4294967296, 1152921504606846976];
function sweep(): void {
  for (let i = 0; i < specials.length; i++) {
    const v = specials[i]!;
    console.log("sp", show(v), show(half(v)), show(neg(v)), show(twice(v)), show(mix(v, v, 0.5)), show(thrice(v)), show(floorHalf(v)));
  }
}

function main(): void {
  console.log("half", show(half(3)), show(half(-0)), show(half(0.5)), show(half(1e308)));
  console.log("mix", show(mix(1, 2, 3)), show(mix(0.1, 0.2, 0.3)), show(mix(-0, 0, -0)));
  console.log("twice", show(twice(5)), show(twice(0.125)), show(neg(0)), show(neg(4)));
  console.log("root", show(root(3, 4)), show(root(0.5, 0.5)), show(root(1e200, 1e200)), show(root(0, -0)));
  console.log("floorHalf", show(floorHalf(5)), show(floorHalf(-5)), show(floorHalf(0.5)), show(floorHalf(-0.5)));
  console.log("ratio", show(ratio(1, 3)), show(ratio(1, 0)), show(ratio(-1, 0)), show(ratio(0, 0)), show(ratio(1, -0)), show(ratio(-0, 5)));
  console.log("bigger", bigger(3, 2), bigger(2, 3), bigger(1, 1), bigger(NaN, 1), bigger(Infinity, 1));
  console.log("select", show(clampLow(0.25)), show(clampLow(0.75)), show(clampLow(-3)), show(fall(-3)), show(fall(3)), show(fall(0)));
  console.log("six", show(sixParams(1, 2, 3, 4, 5, 6)), show(sixParams(0.5, 0.25, 0.125, 8, 1, 2)));
  console.log("tagged", tagged("a", 3, true, 0.25), tagged("b", -1, false, 2));
  console.log("eight", eightParams(1, "x", 2, 3, "y", 4, 5, 6), eightParams(0.5, "p", 0.25, 1, "q", 2, 3, 4));
  console.log("fact", show(fact(5)), show(fact(10)), show(fact(20)), show(fact(0.5)));
  console.log("mutual", show(evenSum(10)), show(oddSum(9)), show(evenSum(0.5)));
  console.log("halves", show(halves(8)), show(halves(1)));
  console.log("throw", guarded(2), guarded(5), guarded(3));
  console.log("finally", show(withFinally(3)), show(withFinally(0.5)), cleanup);
  console.log("default", show(withDefault(3)), show(withDefault(3, 0.25)), show(withDefault(2, 4)));
  console.log("callback", show(applyTwice(alias, 4)), show(applyTwice(viaCallback, 1)), show(viaDirect(4)), show(viaDirect(viaDirect(1))));
  console.log("call", show(viaCall.call(undefined, 3)), show(viaCall(3)));
  console.log("left", show(left(1, 2)), show(left(0.5, 0.25)));
  console.log("nan", show(half(NaN)), show(mix(NaN, 1, 1)), show(root(Infinity, 1)), show(thrice(Infinity)));
  sweep();
}

main();
