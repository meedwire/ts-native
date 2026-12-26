import { console } from "native:console";

// Expressoes `number` compostas com fracao (lane de double em registrador, sem box por
// operacao intermediaria): o resultado tem de ser o do Node para NaN, +-0, +-Infinity,
// transbordo de inteiro para double, inteiros taggeados e doubles boxeados, operandos que
// sao chamadas (a esquerda espera na pilha) e comparacoes com NaN.

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  return "" + x;
}

let calls = 0;
function tick(x: number): number {
  calls = calls + 1;
  return x + 1;
}

function mulMul(a: number): number { return (a * 0.5) * 2; }
function chain(a: number, b: number): number { return ((a * 0.5 + 0.25) * 2 - b) / 4; }
function sumProd(a: number, b: number, c: number, d: number): number { return a * b + c * d; }
function neg(a: number, b: number): number { return -(a * 0.5) - b * 0.25; }
function negNeg(a: number): number { return -(-(a * 0.5) * 2); }
function divs(a: number, b: number): number { return (a / b) / (b / a); }
function lt(a: number, b: number): boolean { return a * 0.5 < b * 0.5; }
function le(a: number, b: number): boolean { return a * 0.5 <= b * 0.5; }
function gt(a: number, b: number): boolean { return a / 2 > b / 2; }
function ge(a: number, b: number): boolean { return a / 2 >= b / 2; }
function eq(a: number, b: number): boolean { return a * 0.5 === b * 0.5; }
function ne(a: number, b: number): boolean { return a * 0.5 !== b * 0.5; }
function sq(a: number, b: number): number { return Math.sqrt(a * a + b * b); }
function sqOne(a: number): number { return Math.sqrt(a); }
function rnd(a: number): number { return Math.round(a * 0.5); }
function rndOne(a: number): number { return Math.round(a); }
function ab(a: number): number { return Math.abs(a * 0.5 - 1); }
function abOne(a: number): number { return Math.abs(a); }
function tr(a: number): number { return Math.trunc(a * 0.5 + 0.25); }
function fl(a: number): number { return Math.floor(a * 0.5 + 0.25); }
function ce(a: number): number { return Math.ceil(a * 0.5 - 0.25); }
function mn(a: number, b: number): number { return Math.min(a * 0.5, b * 0.25); }
function mx(a: number, b: number): number { return Math.max(a * 0.5, b * 0.25); }
function mixCall(a: number, b: number): number { return a * 0.5 + tick(b) * 0.5; }
function mixCallLeft(a: number, b: number): number { return tick(a) * 0.5 - b * 0.25; }
function viaLocal(a: number): number {
  const half = a * 0.5;
  return half * 2 + half;
}

const values: number[] = [
  0, -0, 1, -1, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 3, 7, -7, 0.25, 100.75,
  1e300, -1e300, 1e308, 2147483647, 4294967296, 9007199254740992, 576460752303423488, 4611686018427387904,
  NaN, Infinity, -Infinity,
];

let line = 0;
for (let i = 0; i < values.length; i++) {
  const a = values[i] as number;
  const b = values[(i * 7 + 3) % values.length] as number;
  line = line + 1;
  console.log(
    "mulMul " + show(mulMul(a)) + " chain " + show(chain(a, b)) + " sumProd " + show(sumProd(a, b, b, a)) +
      " neg " + show(neg(a, b)) + " negNeg " + show(negNeg(a)) + " divs " + show(divs(a, b)),
  );
  console.log(
    "cmp " + lt(a, b) + " " + le(a, b) + " " + gt(a, b) + " " + ge(a, b) + " " + eq(a, b) + " " + ne(a, b) +
      " self " + lt(a, a) + " " + le(a, a) + " " + eq(a, a) + " " + ne(a, a),
  );
  console.log(
    "math " + show(sq(a, b)) + " " + show(sqOne(a)) + " " + show(rnd(a)) + " " + show(rndOne(a)) + " " + show(ab(a)) +
      " " + show(abOne(a)) + " " + show(tr(a)) + " " + show(fl(a)) + " " + show(ce(a)) + " " + show(mn(a, b)) + " " +
      show(mx(a, b)),
  );
  console.log("calls " + show(mixCall(a, b)) + " " + show(mixCallLeft(a, b)) + " " + show(viaLocal(a)) + " n=" + calls);
}
console.log("lines=" + line);

// Meio para +Infinity, -0 e a fronteira de 0.49999999999999994 e 2^52.
const roundCases: number[] = [
  0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 0.49999999999999994, -0.49999999999999994, 4503599627370495.5,
  4503599627370497, -4503599627370497, 0.4999, -0.4999, 1e21, -1e21,
];
for (let i = 0; i < roundCases.length; i++) {
  const x = roundCases[i] as number;
  console.log("round " + show(rndOne(x)) + " " + show(Math.round(x)) + " trunc " + show(Math.trunc(x)) + " abs " + show(abOne(x)));
}

// min/max: NaN, -0 contra +0 e operandos inteiros.
const mm: number[] = [0, -0, NaN, 1, -1, Infinity, -Infinity, 0.5];
for (let i = 0; i < mm.length; i++) {
  for (let j = 0; j < mm.length; j++) {
    const x = mm[i] as number;
    const y = mm[j] as number;
    console.log("mm " + show(Math.min(x * 1.0, y * 1.0)) + " " + show(Math.max(x * 1.0, y * 1.0)) + " " + show(mn(x * 2, y * 4)) + " " + show(mx(x * 2, y * 4)));
  }
}

// `+` so entra na lane com os dois lados numericos; o resto segue a semantica de Value.
function mixedStr(a: number): string { return "x" + (a * 0.5 + a * 0.25); }
function polyAdd(a: string, b: number): string { return "" + (a + b * 0.5 + b * 0.25); }
function maybe(v: number | undefined, w: number): number {
  if (v === undefined) return w * 0.5 + 0.25;
  return v * 0.5 + w * 0.25;
}
console.log("mixedStr " + mixedStr(3) + " " + mixedStr(-0.5));
console.log("polyAdd " + polyAdd("s", 2) + " " + polyAdd("", 4));
console.log("maybe " + show(maybe(undefined, 3)) + " " + show(maybe(2, 3)) + " " + show(maybe(NaN, 3)));

// Ordem de avaliacao: esquerda antes da direita, cada chamada uma vez.
let trace = "";
function lo(x: number): number { trace = trace + "L"; return x; }
function ro(x: number): number { trace = trace + "R"; return x; }
const ordered = lo(3) * 0.5 + ro(4) * 0.25 - lo(1) / 4;
console.log("order " + show(ordered) + " " + trace);

// Condicoes de laco e acumuladores com a expressao na lane.
let steps = 0;
let w = 0;
while (w * 0.5 < 7 / 3) {
  w = w + 1;
  steps = steps + 1;
}
console.log("while " + steps + " " + w);
let acc = 0;
for (let k = 0; k < 20; k++) acc = acc + (k * 0.5 + 0.25) * 2 - k;
console.log("acc " + show(acc));

// `Math.*` com argumento de tipo desconhecido (leitura de array/campo): entra pelo corpo TS do runtime
// (ToNumber) e, nele, pela instrucao de maquina; o resultado e o do Node.
const bag: number[] = [0, -0, 0.5, -0.5, 1.5, -1.5, 2.5, 16, 17, -4, NaN, Infinity, -Infinity, 1e21, 0.49999999999999994, 4503599627370497];
const holder = { v: 2.25, w: -6.5 };
for (let i = 0; i < bag.length; i++) {
  const x = bag[i] as number;
  console.log(
    "dyn " + show(Math.sqrt(bag[i] as number)) + " " + show(Math.abs(bag[i] as number)) + " " + show(Math.round(bag[i] as number)) + " " +
      show(Math.trunc(bag[i] as number)) + " " + show(Math.floor(bag[i] as number)) + " " + show(Math.ceil(bag[i] as number)) + " " +
      show(Math.min(bag[i] as number, x * 0.5)) + " " + show(Math.max(bag[i] as number, holder.w)),
  );
}
console.log("holder " + show(Math.sqrt(holder.v)) + " " + show(Math.round(holder.w)) + " " + show(Math.abs(holder.w)) + " " + show(Math.trunc(holder.w)));
console.log("NUMBER_F64_LANE_EXPRESSIONS_DONE");
