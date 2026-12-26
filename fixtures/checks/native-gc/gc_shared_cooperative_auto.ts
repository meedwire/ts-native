import { abi, foreign, type i32, type usize } from "native:ffi";

const gcSetCooperative = foreign.lib("c").fn<(enabled: usize) => usize>(
  "ntsc_gc_set_cooperative",
);
const gcAllocRaw = foreign.lib("c").fn<(bytes: usize) => usize>(
  "ntsc_gc_alloc_raw_impl",
);
const gcStep = foreign.lib("c").fn<(maxWork: usize) => usize>("ntsc_gc_step");
const gcPending = foreign.lib("c").fn<() => usize>("ntsc_gc_pending");
const gcPhase = foreign.lib("c").fn<() => usize>("ntsc_gc_phase");
const gcLiveBytes = foreign.lib("c").fn<() => usize>("ntsc_gc_live_bytes");
const gcAutoThresholdBytes = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_auto_threshold_bytes",
);
const gcLastMarkUs = foreign.lib("c").fn<() => usize>("ntsc_gc_last_mark_us");
const gcLastSweepHeaders = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_sweep_headers",
);

let cooperativeAutoResult = 0;
const enabled: usize = 1;
if (gcSetCooperative(enabled) === 1) cooperativeAutoResult += 1;
const initialThreshold = gcAutoThresholdBytes();
if (initialThreshold === 16 * 1024 * 1024) cooperativeAutoResult += 64;

let discarded = gcAllocRaw(17 * 1024 * 1024);
discarded = 0;
gcAllocRaw(64);

// Crossing the allocator threshold records a request but cannot mark while
// the caller is still constructing the allocation it just asked for.
if (
  gcLiveBytes() >= initialThreshold &&
  gcPending() === 1 &&
  gcPhase() === 1
) {
  cooperativeAutoResult += 128;
}
if (gcLastMarkUs() === 0) cooperativeAutoResult += 2;
if (gcStep(0) === 1 && gcLastMarkUs() === 0) cooperativeAutoResult += 4;
if (
  gcStep(1) === 1 &&
  gcLastMarkUs() > 0 &&
  gcLastSweepHeaders() === 0
) {
  cooperativeAutoResult += 8;
}

let status = 1;
let steps = 0;
while (status === 1 && steps < 100000) {
  status = gcStep(4096);
  steps += 1;
}
if (status === 2 && steps > 0) cooperativeAutoResult += 16;
if (gcStep(4096) === 0) cooperativeAutoResult += 32;
if (discarded !== 0) cooperativeAutoResult = 0;

@abi("value", "raw-return")
function ntsc_gc_shared_cooperative_auto_probe_result(): i32 {
  return cooperativeAutoResult;
}
