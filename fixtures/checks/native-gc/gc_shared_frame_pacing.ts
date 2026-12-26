import { abi, foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const pacingLibc = foreign.lib("c");
const pacingMalloc = pacingLibc.fn<(bytes: usize) => ptr<"void">>("malloc");
const pacingFree = pacingLibc.fn<(address: ptr<"void">) => void>("free");
const pacingRegister = pacingLibc.fn<(address: ptr<"void">, bytes: usize) => usize>("ntsc_gc_register_root_range_raw");
const pacingUnregister = pacingLibc.fn<(address: ptr<"void">) => usize>("ntsc_gc_unregister_root_range_raw");
const pacingAllocate = pacingLibc.fn<(bytes: usize) => usize>("ntsc_gc_alloc_raw_impl");
const pacingCooperative = pacingLibc.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const pacingFrame = pacingLibc.fn<() => usize>("ntsc_gc_collect_auto_frame");
const pacingPending = pacingLibc.fn<() => usize>("ntsc_gc_pending");
const pacingDrain = pacingLibc.fn<() => usize>("ntsc_gc_collect");
const pacingLive = pacingLibc.fn<() => usize>("ntsc_gc_live_bytes");
const pacingThreshold = pacingLibc.fn<() => usize>("ntsc_gc_auto_threshold_bytes");
const pacingMib = 1024 * 1024;

// A registered root keeps the live set above both the 24 MiB startup cap
// and the 64 MiB scheduling floor. No frame below allocates a new root.
function checkFramePacing(pacingSlot: ptr<"void">): number {
  pacingCooperative(1);
  mem.writeUsize(pacingSlot, 0, pacingAllocate(74 * pacingMib));
  pacingFrame();
  if (pacingPending() !== 1) return 1;
  pacingDrain();
  const base = pacingLive();
  if (base < 74 * pacingMib) return 2;
  if (pacingThreshold() !== base + 16 * pacingMib) return 10;
  if (pacingPending() !== 0) return 3;
  pacingFrame();
  if (pacingPending() !== 0) return 4;

  // Demand a request on every 12th MiB, never earlier. After draining,
  // tolerate one conservative stack root but no cycle-over-cycle growth.
  let cycle = 0;
  while (cycle < 4) {
    let step = 0;
    while (step < 12) {
      pacingAllocate(pacingMib);
      pacingFrame();
      step += 1;
      if (step < 12 && pacingPending() !== 0) return 5;
    }
    if (pacingPending() !== 1) return 6;
    pacingDrain();
    if (pacingLive() < 74 * pacingMib || pacingLive() > base + 2 * pacingMib) return 7;
    pacingFrame();
    if (pacingPending() !== 0) return 8;
    cycle += 1;
  }
  // Synchronous callers must also leave sub-budget garbage alone.
  pacingCooperative(0);
  pacingAllocate(pacingMib);
  const before = pacingLive();
  pacingFrame();
  if (pacingLive() !== before) return 9;
  return 0;
}

const pacingSlot = pacingMalloc(8);
mem.writeUsize(pacingSlot, 0, 0);
pacingRegister(pacingSlot, 8);
const pacingResult = checkFramePacing(pacingSlot);
pacingUnregister(pacingSlot);
pacingFree(pacingSlot);

@abi("value", "raw-return")
function ntsc_gc_shared_frame_pacing_result(): i32 {
  return pacingResult;
}
