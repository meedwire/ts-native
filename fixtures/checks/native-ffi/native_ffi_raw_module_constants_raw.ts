import { abi, foreign, type i32, type usize } from "native:ffi";
import { BACK, STEP, WIDE } from "./native_ffi_raw_module_constants_plain.ts";

"use raw";

const inner = foreign.lib("c").fn<(v: i32) => i32>("abs");
export const TAKER = -21, SIZE = 24, NEXT = SIZE + 8;
/** WM_APP */
export const UP = 0x8000;
export function plusTaker(v: i32): i32 { return v + inner(TAKER); }
abi.c(plusTaker);
export const AFTER = STEP + 1;
export function plusStep(v: usize): usize { return v + STEP + AFTER + BACK + WIDE; }
abi.c(plusStep);
