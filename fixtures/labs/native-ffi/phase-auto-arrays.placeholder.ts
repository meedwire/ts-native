import { foreign } from "native:ffi";

void foreign;

export const phaseAutoArrays = {
  phase: "auto-arrays",
  library: "phase0_ffi_host",
  symbol: "ffi_sum_i32",
  intendedSignature: "(values: readonly number[]) => number",
  note: "automatic array marshalling phase gate only",
  status: "placeholder",
} as const;
