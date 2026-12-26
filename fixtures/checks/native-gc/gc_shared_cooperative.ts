import { mem } from "native:mem";
import { abi, foreign, type i32, type ptr, type usize } from "native:ffi";

const gcSetCooperative = foreign.lib("c").fn<(enabled: usize) => usize>(
  "ntsc_gc_set_cooperative",
);
const gcRequest = foreign.lib("c").fn<() => usize>("ntsc_gc_request");
const gcPending = foreign.lib("c").fn<() => usize>("ntsc_gc_pending");
const gcPhase = foreign.lib("c").fn<() => usize>("ntsc_gc_phase");
const gcStep = foreign.lib("c").fn<(maxWork: usize) => usize>("ntsc_gc_step");
const gcCollect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const gcAllocRaw = foreign.lib("c").fn<(bytes: usize) => ptr<"void">>(
  "ntsc_gc_alloc_raw_impl",
);
const gcLastMarkUs = foreign.lib("c").fn<() => usize>("ntsc_gc_last_mark_us");
const gcLastSweepHeaders = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_sweep_headers",
);
const gcLastDeadHeaders = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_dead_headers",
);
const gcLastReleaseChunks = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_release_chunks",
);
const gcLastReleasedChunks = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_released_chunks",
);
const gcLastRebuildHeaders = foreign.lib("c").fn<() => usize>(
  "ntsc_gc_last_rebuild_headers",
);

type Node = { value: number; child: Node | null };

let cooperativeProbeResult = 0;
const roots: Node[] = [];
let i = 0;
while (i < 7000) {
  const garbage: Node = { value: i, child: { value: i + 1, child: null } };
  if (garbage.value < 0) roots.push(garbage);
  i += 1;
}

// Oversized raw allocations each own a chunk. Foreign-handle wrappers are GC
// leaves, so their embedded addresses do not pin these discarded raw blocks;
// release must detach at least one empty chunk before rebuild publishes lists.
let oversized = gcAllocRaw(65536);
mem.writeUsize(oversized, 0, 1);
let oversizedIndex = 1;
while (oversizedIndex < 6) {
  oversized = gcAllocRaw(65536);
  mem.writeUsize(oversized, 0, oversizedIndex + 1);
  oversizedIndex += 1;
}

const survivor: Node = { value: 11, child: null };
roots.push(survivor);

const dynamicEnabled: usize = roots.length > 0 ? 1 : 0;
if (gcSetCooperative(dynamicEnabled) === 1) cooperativeProbeResult += 1;
if (gcRequest() === 1 && gcPending() === 1 && gcPhase() === 1) {
  cooperativeProbeResult += 2;
}

// maxWork=1 is consumed by the indivisible mark. Sweep must not have started.
const markStatus = gcStep(1);
if (
  markStatus === 1 &&
  gcPhase() === 2 &&
  gcLastMarkUs() > 0 &&
  gcLastSweepHeaders() === 0
) {
  cooperativeProbeResult += 4;
}

// Both the allocation and this edge mutation happen after the mark snapshot.
// The new node is outside sweep_cursor and must remain usable after the cycle.
const afterMark: Node = { value: 23, child: null };
survivor.child = afterMark;
roots.push(afterMark);

let duringRelease: Node | null = null;
let duringRebuild: Node | null = null;
let status = markStatus;
let steps = 0;
let budgetRespected = 1;
while (status === 1 && steps < 100000) {
  const sweepBefore = gcLastSweepHeaders();
  const releaseBefore = gcLastReleaseChunks();
  const rebuildBefore = gcLastRebuildHeaders();
  status = gcStep(7);
  const sweepAfter = gcLastSweepHeaders();
  const releaseAfter = gcLastReleaseChunks();
  const rebuildAfter = gcLastRebuildHeaders();
  const workDelta =
    sweepAfter - sweepBefore +
    (releaseAfter - releaseBefore) +
    (rebuildAfter - rebuildBefore);
  if (workDelta > 7) budgetRespected = 0;
  if (duringRelease === null && releaseAfter > releaseBefore) {
    duringRelease = { value: 31, child: null };
    roots.push(duringRelease);
  }
  if (duringRebuild === null && rebuildAfter > rebuildBefore) {
    duringRebuild = { value: 47, child: null };
    roots.push(duringRebuild);
  }
  steps += 1;
}

if (
  status === 2 &&
  gcStep(7) === 0 &&
  gcPending() === 0 &&
  gcPhase() === 0
) {
  cooperativeProbeResult += 8;
}
if (budgetRespected === 1 && steps > 1) cooperativeProbeResult += 16;
if (
  survivor.value === 11 &&
  survivor.child !== null &&
  survivor.child.value === 23 &&
  duringRelease !== null &&
  duringRelease.value === 31 &&
  duringRebuild !== null &&
  duringRebuild.value === 47
) {
  cooperativeProbeResult += 32;
}
if (
  gcLastSweepHeaders() > 0 &&
  gcLastDeadHeaders() > 0 &&
  gcLastReleaseChunks() > 0 &&
  gcLastReleasedChunks() > 0 &&
  gcLastRebuildHeaders() > 0
) {
  cooperativeProbeResult += 64;
}

// A synchronous manual collect must drain an already-started cooperative
// cycle and leave the step API idle.
let secondGarbageIndex = 0;
while (secondGarbageIndex < 3000) {
  const secondGarbage: Node = {
    value: secondGarbageIndex,
    child: { value: secondGarbageIndex + 1, child: null },
  };
  if (secondGarbage.value < 0) roots.push(secondGarbage);
  secondGarbageIndex += 1;
}
const afterRebuild: Node = { value: 59, child: null };
roots.push(afterRebuild);
gcRequest();
gcStep(1);
const manuallyCollected = gcCollect();
if (
  manuallyCollected > 0 &&
  gcStep(1) === 0 &&
  afterRebuild.value === 59
) {
  cooperativeProbeResult += 128;
}

@abi("value", "raw-return")
function ntsc_gc_shared_cooperative_probe_result(): i32 {
  return cooperativeProbeResult;
}
