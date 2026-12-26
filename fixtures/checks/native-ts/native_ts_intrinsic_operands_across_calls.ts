import { console } from "native:console";
import "native:timers";
import {
  __ntsc_array_at_native,
  __ntsc_array_set_native,
  __ntsc_number_add_native,
  __ntsc_number_div_native,
  __ntsc_number_le_native,
  __ntsc_number_lt_native,
  __ntsc_number_mul_native,
  __ntsc_number_sub_native,
  __ntsc_time_get_part_native,
  __ntsc_timer_arm_native,
  __ntsc_timer_pop_ready_native,
  __ntsc_timer_reserve_native,
  __ntsc_timer_wait_ready_or_empty_native,
  __ntsc_time_now_native,
} from "native:ts";

// Regressao: um operando de intrinseco avaliado ANTES de um operando que chama
// uma funcao TS ficava num temporario do pool, que a chamada nao preserva:
// `sub(0, f(x))` lia o `0` de um registrador reaproveitado por `f` e
// `floor(-4.5)` dava -1. Os operandos anteriores agora esperam na pilha
// (emitOperandsAcrossCalls). Auto-verificada: nao ha Node para `native:ts`.
let failures = 0;
function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

function id(x: number): number { return x; }
function first(a: number[]): number[] { return a; }

function ceilPositive(value: number): number {
  if (__ntsc_number_le_native(value, 0)) return 0;
  let whole = 0;
  let step = 1;
  while (__ntsc_number_le_native(step, value) && step < 1073741824) step = __ntsc_number_mul_native(step, 2);
  while (true) {
    const next = __ntsc_number_add_native(whole, step);
    if (__ntsc_number_le_native(next, value)) whole = next;
    if (__ntsc_number_le_native(step, 1)) break;
    step = __ntsc_number_div_native(step, 2);
  }
  return __ntsc_number_lt_native(whole, value) ? __ntsc_number_add_native(whole, 1) : whole;
}
function floorNested(v: number): number {
  return __ntsc_number_sub_native(0, ceilPositive(__ntsc_number_sub_native(0, v)));
}
function halfLeading(ascent: number, content: number): number {
  return __ntsc_number_add_native(id(ascent), ceilPositive(__ntsc_number_div_native(__ntsc_number_sub_native(content, ascent), 2)));
}

expectEq("sub(0, id(-4.5))", __ntsc_number_sub_native(0, id(-4.5)), 4.5);
expectEq("sub(0, id(-4))", __ntsc_number_sub_native(0, id(-4)), 4);
expectEq("sub(10, id(1))", __ntsc_number_sub_native(10, id(1)), 9);
expectEq("add(id(10), id(1))", __ntsc_number_add_native(id(10), id(1)), 11);
expectEq("add(id(10), 1)", __ntsc_number_add_native(id(10), 1), 11);
expectEq("sub(0, sub(0, id(2.5)))", __ntsc_number_sub_native(0, __ntsc_number_sub_native(0, id(2.5))), 2.5);
expectEq("add(2.5, id(sub(0, 2.5)))", __ntsc_number_add_native(2.5, id(__ntsc_number_sub_native(0, 2.5))), 0);
expectEq("sub(0, ceil(sub(0, -4.5)))", floorNested(-4.5), -5);
expectEq("floorNested(-4)", floorNested(-4), -4);
expectEq("halfLeading", halfLeading(3, 10), 7);

const t: number[] = [10, 11, 12, 13];
expectEq("at(a, id(2))", __ntsc_array_at_native(t, id(2)) ?? -1, 12);
expectEq("at(first(a), id(3))", __ntsc_array_at_native(first(t), id(3)) ?? -1, 13);
__ntsc_array_set_native(t, id(1), id(77));
expectEq("set(a, id(1), id(77))", t[1] as number, 77);

// Mesma familia, outros intrinsecos de operando multiplo: `get_part(ms, part, utc)`
// (data) e `timer_reserve(delay, repeat)` avaliavam cada operando num
// temporario do pool; o `id(...)` seguinte o reaproveitava (data dava NaN/1970,
// o timer disparava na hora). Valores de referencia: operandos so com
// identificadores (caminho que nunca chamou funcao entre eles).
function getPartRef(ms: number, part: number, utc: number): number {
  return __ntsc_time_get_part_native(ms, part, utc);
}
function deep(a: number): number {
  return __ntsc_number_sub_native(id(__ntsc_number_add_native(a, 1)), __ntsc_number_add_native(id(1), __ntsc_number_sub_native(id(2), id(2))));
}
const epochMs = 1234567;
for (let part = 0; part < 7; part = part + 1) {
  const ref = getPartRef(epochMs, part, 1);
  expectEq("getPart ids part=" + part, __ntsc_time_get_part_native(id(epochMs), id(part), id(1)), ref);
  expectEq("getPart deep part=" + part, __ntsc_time_get_part_native(epochMs, deep(part), deep(1)), ref);
  expectEq("getPart ms-call part=" + part, __ntsc_time_get_part_native(deep(epochMs), part, 1), ref);
}
function timerElapsed(delay: number, repeat: number): number {
  const t0 = __ntsc_time_now_native();
  const timerId = __ntsc_timer_reserve_native(delay, repeat);
  __ntsc_timer_arm_native(timerId);
  __ntsc_timer_wait_ready_or_empty_native();
  __ntsc_timer_pop_ready_native();
  return __ntsc_time_now_native() - t0;
}
function elapsedOk(elapsed: number): number { return elapsed >= 50 && elapsed < 1000 ? 1 : 0; }
expectEq("timer ref", elapsedOk(timerElapsed(60, 0)), 1);
const t0 = __ntsc_time_now_native();
const timerA = __ntsc_timer_reserve_native(60, id(0));
__ntsc_timer_arm_native(timerA);
__ntsc_timer_wait_ready_or_empty_native();
__ntsc_timer_pop_ready_native();
expectEq("timer reserve(60, id(0))", elapsedOk(__ntsc_time_now_native() - t0), 1);
const t1 = __ntsc_time_now_native();
const timerB = __ntsc_timer_reserve_native(id(60), id(0));
__ntsc_timer_arm_native(timerB);
__ntsc_timer_wait_ready_or_empty_native();
__ntsc_timer_pop_ready_native();
expectEq("timer reserve(id(60), id(0))", elapsedOk(__ntsc_time_now_native() - t1), 1);

console.log("failures=" + failures);
console.log("NATIVE_TS_INTRINSIC_OPERANDS_ACROSS_CALLS_DONE");
