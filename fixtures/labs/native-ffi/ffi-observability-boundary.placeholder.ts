import { foreign, type f32 } from "native:ffi";

const libc = foreign.lib("c");

const unsafeManyFloats = libc.fn<(
  a0: f32,
  a1: f32,
  a2: f32,
  a3: f32,
  a4: f32,
  a5: f32,
  a6: f32,
  a7: f32,
  a8: f32,
) => number>("ntui_ffi_probe_many_f32");

void unsafeManyFloats;

export const ffiObservabilityBoundary = {
  phase: "observability-boundary",
  area: "native:ffi observability",
  issue: "multi-arg f32/string dynamic probes require explicit ABI coverage before being causal evidence",
  saferShape: "validated stack args plus explicit utf8 vs __ntui_ts_string_ref contracts",
  status: "placeholder",
} as const;
