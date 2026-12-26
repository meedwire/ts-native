import { foreign } from "native:ffi";

void foreign;

export const phaseStruct = {
  phase: "struct",
  library: "phase0_ffi_host",
  symbol: "ffi_struct_pair_i32_identity",
  intendedSignature: "(value: ffi_phase0_pair_i32) => ffi_phase0_pair_i32",
  status: "placeholder",
} as const;
