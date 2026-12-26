import { abi, foreign, type i32, type usize } from "native:ffi";

// Call the raw-lane allocator implementation through its raw C scalar ABI.
// One oversized allocation crosses the startup live-byte threshold; the next
// allocation must take the allocator's automatic collection path.
const gcAllocRaw = foreign.lib("c").fn<(bytes: usize) => usize>("ntsc_gc_alloc_raw_impl");
const gcLastMarkUs = foreign.lib("c").fn<() => usize>("ntsc_gc_last_mark_us");
const gcLastRootWords = foreign.lib("c").fn<() => usize>("ntsc_gc_last_root_words");
const gcLastMarkValues = foreign.lib("c").fn<() => usize>("ntsc_gc_last_mark_values");
const gcLastSweepHeaders = foreign.lib("c").fn<() => usize>("ntsc_gc_last_sweep_headers");
const gcLastReleaseChunks = foreign.lib("c").fn<() => usize>("ntsc_gc_last_release_chunks");
const gcLastRebuildChunks = foreign.lib("c").fn<() => usize>("ntsc_gc_last_rebuild_chunks");

let autoProbeResult = 0;
let discarded = gcAllocRaw(17 * 1024 * 1024);
discarded = 0;
gcAllocRaw(64);

if (gcLastMarkUs() > 0) autoProbeResult += 1;
if (gcLastRootWords() > 0) autoProbeResult += 2;
if (gcLastMarkValues() > 0) autoProbeResult += 4;
if (gcLastSweepHeaders() > 0) autoProbeResult += 8;
if (gcLastReleaseChunks() > 0) autoProbeResult += 16;
if (gcLastRebuildChunks() > 0) autoProbeResult += 32;

// Keep the write observable without keeping the oversized allocation rooted.
if (discarded !== 0) autoProbeResult = 0;

@abi("value", "raw-return")
function ntsc_gc_shared_auto_telemetry_probe_result(): i32 {
  return autoProbeResult;
}
