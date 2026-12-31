import { abi, type ptr } from "native:ffi";

"use raw";

@abi("value", "raw-param", "raw-return")
function prova_join(object: number, key: number): number { return object * 100 + key; }

/** Too long to be copied to where it is called. */
@abi("value", "raw-param", "raw-return")
function prova_sum(from: number, to: number): number {
  let even = 0, odd = 0, third = 0;
  for (let i = from; i < to; i++) {
    if ((i & 1) === 0) even = even + i;
    else odd = odd + prova_join(i, 1);
    if (i % 3 === 0) third = third + 1;
    else if (i % 5 === 0) third = third + 7;
  }
  if (third > 1000) return third;
  if (even > odd) return even * 2 + odd;
  return even + odd;
}

function prova_c_join(object: ptr, key: ptr): ptr { return prova_join(object, key); }
abi.c(prova_c_join);
function prova_c_sum(from: ptr, to: ptr): ptr { return prova_sum(from, to); }
abi.c(prova_c_sum);
