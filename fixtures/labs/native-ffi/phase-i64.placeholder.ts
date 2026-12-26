import { foreign } from "native:ffi";

void foreign;

export const phaseI64 = {
  phase: "i64",
  library: "phase0_ffi_host",
  symbol: "ffi_i64_echo",
  intendedSignature: "(value: bigint) => bigint",
  status: "placeholder",
} as const;
