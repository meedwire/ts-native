import { foreign } from "native:ffi";

void foreign;

export const phaseLayoutVar = {
  phase: "layout-and-var",
  library: "phase0_ffi_host",
  symbols: ["ffi_phase0_global_counter", "ffi_struct_pair_i32_identity"],
  intendedApis: [".var<T>(...)", "foreign.struct<T>()", "foreign.array(...)"],
  note: "inventory gate only; no support claim before runtime lands",
  status: "placeholder",
} as const;
