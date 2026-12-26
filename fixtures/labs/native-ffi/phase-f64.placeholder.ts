import { foreign } from "native:ffi";

void foreign;

export const phaseF64 = {
  phase: "f64",
  library: "phase0_ffi_host",
  symbol: "ffi_f64_echo",
  intendedSignature: "(value: number) => number",
  status: "placeholder",
} as const;
