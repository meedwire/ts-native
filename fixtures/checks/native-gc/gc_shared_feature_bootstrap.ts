import { abi, type i32 } from "native:ffi";
import { JSON } from "native:json";

// JSON's runtime allocates sentinel objects before user module initialization.
// The allocator must already have initialized its own constants/control state.
const parsed = JSON.parse<{ value: number }>("{\"value\":42}");
const encoded = JSON.stringify({ value: parsed.value });

@abi("value", "raw-return")
function ntsc_gc_shared_feature_bootstrap_result(): i32 {
  if (parsed.value !== 42) return 1;
  if (encoded !== "{\"value\":42}") return 2;
  return 0;
}
