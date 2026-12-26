import { foreign } from "native:ffi";

void foreign;

export const phaseCallback = {
  phase: "callback",
  gate: "manual-only-until-runtime-phase",
  library: "phase0_ffi_host",
  symbol: "ffi_call_i32_callback",
  intendedSignature: "(callback: ffi_phase0_i32_callback, value: number) => number",
  status: "placeholder",
} as const;
