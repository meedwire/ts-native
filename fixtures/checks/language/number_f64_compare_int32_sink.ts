import { console } from "native:console";

// Comparacao como operacao da lane/convencao FP (operador `< <= > >= === !==` sobre parametros e locais `number`) e
// `| 0`, `^ 0`, `>> 0`, `>>> 0` como sumidouro ToInt32/ToUint32 do double. Semantica IEEE: NaN em toda comparacao e falso
// (so `!==` e verdadeiro), -0 == 0, +-Infinity, inteiros acima de 2^53, bordas de int32/uint32 e valores fora de int64.

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  if (x !== x) return "NaN";
  return "" + x;
}

function lt(a: number, b: number): boolean { return a < b; }
function le(a: number, b: number): boolean { return a <= b; }
function gt(a: number, b: number): boolean { return a > b; }
function ge(a: number, b: number): boolean { return a >= b; }
function eq(a: number, b: number): boolean { return a === b; }
function ne(a: number, b: number): boolean { return a !== b; }

function bit(flag: boolean): string { return flag ? "1" : "0"; }

// Parametros `number` usados so em comparacao (viram FP) e em aritmetica.
function allCompare(a: number, b: number): string {
  const x = a * 1;
  const y = b * 1;
  return bit(lt(x, y)) + bit(le(x, y)) + bit(gt(x, y)) + bit(ge(x, y)) + bit(eq(x, y)) + bit(ne(x, y)) + "|" +
    bit(x < y) + bit(x <= y) + bit(x > y) + bit(x >= y) + bit(x === y) + bit(x !== y);
}

function clampNonNegative(value: number): number {
  if (value !== value) return 0;
  return value >= 0 ? value + 0 : 0;
}

function maxOf(a: number, b: number): number {
  return a >= b ? a + 0 : b + 0;
}

function minOf(a: number, b: number): number {
  return a <= b ? a + 0 : b + 0;
}

function clampRange(value: number, min: number, max: number): number {
  if (max < min) return min + 0;
  const aboveMin = value < min ? min + 0 : value + 0;
  return max < aboveMin ? max + 0 : aboveMin;
}

// Comparacao encadeada e comparacao de comparacoes.
function chained(a: number, b: number, c: number): string {
  const inOrder = lt(a, b) && lt(b, c);
  const sameSide = (a < b) === (b < c);
  const between = ge(b, a) && le(b, c);
  return bit(inOrder) + bit(sameSide) + bit(between) + bit(a < b && b < c) + bit(!(a < b) || !(b < c));
}

// -0: so a divisao revela o sinal; add(x, 0) normaliza -0 para +0 (IEEE), como o Value.
function zeros(a: number): string {
  const z = a * -1;
  return show(z) + ":" + show(z + 0) + ":" + bit(eq(z, 0)) + bit(lt(z, 0)) + bit(ge(z, 0)) + ":" + show(maxOf(z, 0)) + ":" + show(minOf(0, z));
}

const samples: number[] = [
  0, -0, 1, -1, 0.5, -0.5, 1.5, 2.5, -2.5, 0.1, 1e-300, 5e-324, -5e-324,
  NaN, Infinity, -Infinity, 1.7976931348623157e308, -1.7976931348623157e308,
  2147483647, 2147483648, 2147483649, -2147483648, -2147483649, 4294967295, 4294967296, 4294967297, -4294967296,
  9007199254740991, 9007199254740992, 9007199254740994, -9007199254740992,
  1152921504606846976, -1152921504606846976, 9223372036854775807, 9223372036854775808, -9223372036854775808,
  18446744073709551616, 1e19, 1e20, 3.0000000000000004e21, 1.2345678901234567e30, 2147483647.9, -2147483648.9, 4294967295.5, 1000.7,
];

function i32(x: number): number { return (x * 1) | 0; }
function i32Left(x: number): number { return 0 | (x * 1); }
function xor0(x: number): number { return (x * 1) ^ 0; }
function sar0(x: number): number { return (x * 1) >> 0; }
function u32(x: number): number { return (x * 1) >>> 0; }
function i32Half(x: number): number { return (x / 2) | 0; }
function i32Sum(x: number): number { return (x + 0.25 - 0.25) | 0; }
function i32Nested(x: number): number { return (((x * 1) | 0) * 3) | 0; }
function i32Sum2(a: number, b: number): number { return (a * 1 + b * 1) | 0; }

// O sumidouro alimenta locais crus e aritmetica da lane (sem caixa no meio).
function packed(a: number, b: number): number {
  const ia = (a * 0.5) | 0;
  const ib = (b * 0.5) | 0;
  return (ia + ib) * 2 + (ia - ib);
}
function hashLike(x: number): number {
  let h = (x * 4) | 0;
  h = (h * 31 + ((x * 0.25) | 0)) % 1000003;
  return h;
}
function unsignedMix(x: number): number {
  const u = (x * 1) >>> 0;
  const i = (x * 1) | 0;
  return u - i;
}

function conv(x: number): string {
  return show(i32(x)) + " " + show(i32Left(x)) + " " + show(xor0(x)) + " " + show(sar0(x)) + " " + show(u32(x)) + " " +
    show(i32Half(x)) + " " + show(i32Sum(x)) + " " + show(i32Nested(x)) + " " + show(i32Sum2(x, 0.5)) + " " +
    show(packed(x, 1.5)) + " " + show(hashLike(x)) + " " + show(unsignedMix(x));
}

// `+=`, `-=`, `*=`, `/=` em local `number` (acumulador de laco), com NaN e Infinity propagando.
function accumulate(seed: number, n: number): string {
  let s = seed;
  let t = 1;
  let u = seed;
  let v = 100;
  for (let i = 0; i < n; i++) {
    s += i * 0.5;
    t *= 1.5;
    u -= i;
    v /= 2;
  }
  return show(s) + "," + show(t) + "," + show(u) + "," + show(v) + "," + bit(s > u) + bit(t >= v);
}

function zerosOf(a: number): number { return a * 0; }

let index = 0;
for (const a of samples) {
  console.log("conv " + show(a) + " => " + conv(a));
  console.log("clamp " + show(a) + " => " + show(clampNonNegative(a)) + " " + show(zerosOf(a)));
  let other = 0;
  for (const b of samples) {
    if ((other + index) % 5 === 0) {
      console.log("cmp " + show(a) + " " + show(b) + " => " + allCompare(a, b) + " " + show(maxOf(a, b)) + " " + show(minOf(a, b)) +
        " " + show(clampRange(a, b, 10)) + " " + show(clampRange(5, a, b)));
    }
    other++;
  }
  index++;
}

console.log(chained(1, 2, 3) + " " + chained(3, 2, 1) + " " + chained(NaN, 2, 3) + " " + chained(1, NaN, 3) + " " + chained(1, 2, NaN) +
  " " + chained(2, 2, 2) + " " + chained(-0, 0, 0.5) + " " + chained(Infinity, Infinity, Infinity));
console.log(zeros(0) + " " + zeros(-0) + " " + zeros(1) + " " + zeros(NaN));
console.log(accumulate(0.5, 10) + " " + accumulate(NaN, 4) + " " + accumulate(Infinity, 3) + " " + accumulate(9007199254740992, 5) + " " + accumulate(-0, 0));
