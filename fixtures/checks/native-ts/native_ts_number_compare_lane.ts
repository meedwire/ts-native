import { console } from "native:console";
import {
  __ntsc_number_add_native,
  __ntsc_number_ge_native,
  __ntsc_number_gt_native,
  __ntsc_number_le_native,
  __ntsc_number_lt_native,
  __ntsc_value_strict_eq_native,
  __ntsc_value_strict_ne_native,
} from "native:ts";

// Comparacao `lt/le/gt/ge/eq/ne` de `native:number` como operacao da lane e da convencao FP (f64-abi.ts,
// NTSC_F64_CMP): o resultado tem de ser o do operador JS (NaN: tudo falso, so `!==` verdadeiro; -0 === 0; +-Infinity;
// inteiros acima de 2^53). Auto-verificada: nao ha Node para `native:ts`; o gabarito e o operador, e pares fixos
// abaixo ancoram os casos de NaN e -0 sem depender de comparacao nenhuma.

let failures = 0;

function show(x: number): string {
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  if (x !== x) return "NaN";
  return "" + x;
}

function lt(a: number, b: number): boolean { return __ntsc_number_lt_native(a, b); }
function le(a: number, b: number): boolean { return __ntsc_number_le_native(a, b); }
function gt(a: number, b: number): boolean { return __ntsc_number_gt_native(a, b); }
function ge(a: number, b: number): boolean { return __ntsc_number_ge_native(a, b); }
function eq(a: number, b: number): boolean { return __ntsc_value_strict_eq_native(a, b); }
function ne(a: number, b: number): boolean { return __ntsc_value_strict_ne_native(a, b); }

function bit(flag: boolean): string { return flag ? "1" : "0"; }

// Parametros `number` usados so em comparacao e em aritmetica (viram FP).
function viaIntrinsics(a: number, b: number): string {
  const x = a * 1;
  const y = b * 1;
  return bit(lt(x, y)) + bit(le(x, y)) + bit(gt(x, y)) + bit(ge(x, y)) + bit(eq(x, y)) + bit(ne(x, y));
}

function viaIntrinsicsDirect(a: number, b: number): string {
  const x = a + 0;
  const y = b + 0;
  return bit(__ntsc_number_lt_native(x, y)) + bit(__ntsc_number_le_native(x, y)) + bit(__ntsc_number_gt_native(x, y)) +
    bit(__ntsc_number_ge_native(x, y)) + bit(__ntsc_value_strict_eq_native(x, y)) + bit(__ntsc_value_strict_ne_native(x, y));
}

function viaOperators(a: number, b: number): string {
  const x = a * 1;
  const y = b * 1;
  return bit(x < y) + bit(x <= y) + bit(x > y) + bit(x >= y) + bit(x === y) + bit(x !== y);
}

function clampNonNegative(value: number): number {
  if (value !== value) return 0;
  return __ntsc_number_ge_native(value, 0) ? __ntsc_number_add_native(value, 0) : 0;
}

function maxOf(a: number, b: number): number {
  return __ntsc_number_ge_native(a, b) ? __ntsc_number_add_native(a, 0) : __ntsc_number_add_native(b, 0);
}

function clampRange(value: number, min: number, max: number): number {
  if (__ntsc_number_lt_native(max, min)) return __ntsc_number_add_native(min, 0);
  const aboveMin = __ntsc_number_lt_native(value, min) ? __ntsc_number_add_native(min, 0) : __ntsc_number_add_native(value, 0);
  return __ntsc_number_lt_native(max, aboveMin) ? __ntsc_number_add_native(max, 0) : aboveMin;
}

function expectEq(label: string, got: string, want: string): void {
  if (got !== want) {
    failures++;
    console.log("FAIL " + label + ": got " + got + " want " + want);
  }
}

const samples: number[] = [
  0, -0, 1, -1, 0.5, -0.5, 0.1, 5e-324, -5e-324, NaN, Infinity, -Infinity, 1.7976931348623157e308,
  2147483647, 2147483648, -2147483649, 4294967296, 9007199254740991, 9007199254740992, 9007199254740994,
  1152921504606846976, -1152921504606846976, 9223372036854775808, 1e300, 3.5, 100.25,
];

for (const a of samples) {
  for (const b of samples) {
    const want = viaOperators(a, b);
    const label = show(a) + " vs " + show(b);
    expectEq("wrapper " + label, viaIntrinsics(a, b), want);
    expectEq("direct " + label, viaIntrinsicsDirect(a, b), want);
    const above = a < b ? b + 0 : a + 0;
    const wantClamp = show(10 < b ? b + 0 : 10 < above ? 10 : above);
    expectEq("clampRange " + label, show(clampRange(a, b, 10)), wantClamp);
    const wantMax = a >= b ? a + 0 : b + 0;
    expectEq("max " + label, show(maxOf(a, b)), show(wantMax));
    console.log("pair " + label + " => " + viaIntrinsics(a, b) + " " + viaIntrinsicsDirect(a, b) + " " + show(maxOf(a, b)) + " " + show(clampRange(a, b, 10)));
  }
  const wantNonNeg = a !== a ? 0 : a >= 0 ? a + 0 : 0;
  expectEq("clampNonNegative " + show(a), show(clampNonNegative(a)), show(wantNonNeg));
  console.log("nonneg " + show(a) + " => " + show(clampNonNegative(a)));
}

// Ancoras fixas (sem usar comparacao nenhuma para gerar o esperado).
expectEq("NaN vs 1", viaIntrinsics(NaN, 1), "000001");
expectEq("1 vs NaN", viaIntrinsics(1, NaN), "000001");
expectEq("NaN vs NaN", viaIntrinsics(NaN, NaN), "000001");
expectEq("-0 vs 0", viaIntrinsics(-0, 0), "010110");
expectEq("0 vs -0", viaIntrinsics(0, -0), "010110");
expectEq("Inf vs Inf", viaIntrinsics(Infinity, Infinity), "010110");
expectEq("-Inf vs Inf", viaIntrinsics(-Infinity, Infinity), "110001");
expectEq("2^53 vs 2^53+2", viaIntrinsics(9007199254740992, 9007199254740994), "110001");
expectEq("2^60 vs 2^60", viaIntrinsics(1152921504606846976, 1152921504606846976), "010110");
expectEq("clampNonNegative(-0)", show(clampNonNegative(-0)), "0");
expectEq("clampNonNegative(NaN)", show(clampNonNegative(NaN)), "0");
expectEq("clampNonNegative(-3)", show(clampNonNegative(-3)), "0");
expectEq("clampNonNegative(2.5)", show(clampNonNegative(2.5)), "2.5");
expectEq("clampRange(5, 1, 3)", show(clampRange(5, 1, 3)), "3");
expectEq("clampRange(0.5, 1, 3)", show(clampRange(0.5, 1, 3)), "1");
expectEq("clampRange(2, 3, 1)", show(clampRange(2, 3, 1)), "3");
expectEq("clampRange(NaN, 1, 3)", show(clampRange(NaN, 1, 3)), "NaN");

console.log("failures=" + failures);
console.log("NATIVE_TS_NUMBER_COMPARE_LANE_DONE");
